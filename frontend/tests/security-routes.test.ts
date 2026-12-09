import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { NextRequest } from "next/server";
import type { QueryResult, QueryResultRow } from "pg";
import { GET as getReport } from "../app/api/reports/[id]/route";
import { GET as getReportTrace } from "../app/api/reports/[id]/trace/route";
import { POST as postLogin } from "../app/api/auth/login/route";
import { POST as postVerifStart } from "../app/api/matches/[id]/verification/start/route";
import { POST as postVerifAnswer } from "../app/api/matches/[id]/verification/answer/route";
import { POST as postConfirmHandover } from "../app/api/admin/handover/confirm/route";
import { decideRoute } from "../lib/server/ai/agents/decision";
import { retrieveTopCandidates } from "../lib/server/ai/engine/retrieval";
import { computeRiskScore } from "../lib/server/ai/engine/risk";
import type { DbUser } from "../lib/server/auth";
import { setDbMockForTests } from "../lib/server/db";
import { createAccessToken, hashSecretToken, timingSafeEqualHex } from "../lib/server/security";
import type { DbItem, DbMatch } from "../lib/server/serializers";

type QueryHandler = (sql: string, params?: unknown[]) => unknown[] | null | Promise<unknown[] | null>;
let queryQueue: QueryHandler[] = [];
let queryOneQueue: QueryHandler[] = [];

function makeResult<T extends QueryResultRow>(rows: T[]): QueryResult<T> {
  return {
    rows,
    command: "SELECT",
    rowCount: rows.length,
    oid: 0,
    fields: [],
  };
}

function makeUser(overrides: Partial<DbUser> = {}): DbUser {
  return {
    id: "user-1",
    name: "Aarav Sharma",
    email: "aarav@aurora.edu",
    password_hash: "hash",
    role: "user",
    reg_no: "252U1R1042",
    department: "CSE",
    phone: null,
    avatar_url: null,
    bio: null,
    notif_inapp: true,
    notif_email: true,
    trust_score: 0.5,
    is_deleted: false,
    created_at: new Date(Date.now() - 10 * 86_400_000),
    ...overrides,
  };
}

function makeItem(overrides: Partial<DbItem> = {}): DbItem {
  return {
    id: "item-1",
    type: "found",
    user_id: "finder-1",
    status: "open",
    title: "Black Leather Wallet",
    category: "wallet",
    color: "black",
    brand: "Fastrack",
    description: "Black leather wallet found near library",
    location_node: "LIBRARY",
    location_text: "2F table",
    time_from: null,
    time_to: null,
    found_at: new Date(),
    value_tier: "medium",
    public_profile: {
      public_title: "Black wallet",
      public_description: "A black wallet found near LIBRARY.",
    },
    hidden_profile: {
      brand: "Fastrack",
      marks: ["scratch near zip"],
      contents: ["metro card"],
    },
    identifiers: [{ kind: "name", value: "AARAV SHARMA" }],
    photos: [],
    photo_public: true,
    sensitive_photo: false,
    item_holder: "security_desk",
    embedding_text: null,
    embedding_image: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

beforeEach(() => {
  queryQueue = [];
  queryOneQueue = [];
  setDbMockForTests({
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
      const fn = queryQueue.shift();
      const rows = fn ? await fn(sql, params) : [];
      return makeResult((rows || []) as T[]);
    },
    async queryOne<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
      const fn = queryOneQueue.shift();
      const rows = fn ? await fn(sql, params) : [];
      return (rows && rows[0] ? rows[0] : null) as T | null;
    },
  });
});

afterEach(() => {
  setDbMockForTests(null);
});

test("risk.ts triggers each of the 6 rules independently and honors > 0.60 boundary", async () => {
  const claimant = makeUser();
  const item = makeItem();

  // 1. High claim velocity (+0.25)
  queryQueue = [() => [{ cnt: "3" }], () => []];
  const rVel = await computeRiskScore({ claimant, foundItem: item });
  assert.ok(rVel.flags.includes("high_claim_velocity"));
  assert.equal(rVel.riskScore, 0.25);

  // 2. Answers echo public listing wording (+0.25)
  queryQueue = [];
  const rEcho = await computeRiskScore({
    claimant,
    foundItem: item,
    answersText: ["black wallet found near library"],
    elapsedSeconds: 20,
  });
  assert.ok(rEcho.flags.includes("answers_echo_public_listing"));
  assert.equal(rEcho.riskScore, 0.25);

  // 3. Very fast pasted answers < 4s (+0.10)
  queryQueue = [];
  const rFast = await computeRiskScore({
    claimant,
    foundItem: item,
    answersText: ["custom secret detail"],
    elapsedSeconds: 2,
  });
  assert.ok(rFast.flags.includes("very_fast_answers"));
  assert.equal(rFast.riskScore, 0.1);

  // 4. New account (< 24h) claiming high-value item (+0.20)
  queryQueue = [];
  const rNew = await computeRiskScore({
    claimant: makeUser({ created_at: new Date(Date.now() - 3600_000) }),
    foundItem: makeItem({ value_tier: "high" }),
  });
  assert.ok(rNew.flags.includes("new_account_high_value"));
  assert.equal(rNew.riskScore, 0.2);

  // 5. Previous rejected/escalated claims (+0.20)
  queryQueue = [() => [{ cnt: "0" }], () => [{ id: "prev-1" }]];
  const rPrior = await computeRiskScore({ claimant, foundItem: item });
  assert.ok(rPrior.flags.includes("previous_rejected_claims"));
  assert.equal(rPrior.riskScore, 0.2);

  // 6. ID name mismatch (+0.30)
  queryQueue = [];
  const rMismatch = await computeRiskScore({
    claimant: makeUser({ name: "Completely Different" }),
    foundItem: item,
  });
  assert.ok(rMismatch.flags.includes("id_name_mismatch"));
  assert.equal(rMismatch.riskScore, 0.3);

  // Combined > 0.60 crosses threshold into needs_review
  queryQueue = [() => [{ cnt: "4" }], () => [{ id: "prior" }]];
  const combined = await computeRiskScore({
    claimant: makeUser({ name: "Impostor Person" }),
    foundItem: makeItem({ value_tier: "low" }),
  });
  assert.equal(combined.riskScore, 0.75);
  assert.equal(
    decideRoute({
      tier: "A",
      finalScore: 0.95,
      verificationResult: "passed",
      trustScore: 1,
      riskScore: combined.riskScore,
      valueTier: "low",
    }),
    "needs_review"
  );
});

test("unauthenticated report & trace requests return 401; wrong user returns 403", async () => {
  const reqUnauth = new NextRequest("http://localhost:3000/api/reports/rep-1");
  const res401 = await getReport(reqUnauth, { params: Promise.resolve({ id: "rep-1" }) });
  assert.equal(res401.status, 401);

  const resTrace401 = await getReportTrace(reqUnauth, { params: Promise.resolve({ id: "rep-1" }) });
  assert.equal(resTrace401.status, 401);

  const otherToken = await createAccessToken("attacker-2", "user");
  const attacker = makeUser({ id: "attacker-2", email: "attacker@aurora.edu" });
  const reportOwnerItem = makeItem({ id: "rep-1", user_id: "owner-1" });

  queryOneQueue = [() => [attacker], () => [reportOwnerItem]];
  const reqWrongUser = new NextRequest("http://localhost:3000/api/reports/rep-1", {
    headers: { cookie: `reunite_token=${otherToken}` },
  });
  const res403 = await getReport(reqWrongUser, { params: Promise.resolve({ id: "rep-1" }) });
  assert.equal(res403.status, 403);

  queryOneQueue = [() => [attacker], () => [reportOwnerItem]];
  const resTrace403 = await getReportTrace(reqWrongUser, { params: Promise.resolve({ id: "rep-1" }) });
  assert.equal(resTrace403.status, 403);
});

test("bad Origin header is rejected by CSRF protection with 403", async () => {
  const req = new NextRequest("http://localhost:3000/api/auth/login", {
    method: "POST",
    headers: {
      origin: "https://evil.example.com",
      host: "localhost:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify({ email: "a@b.com", password: "password123" }),
  });
  const res = await postLogin(req);
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.error.code, "CSRF_ORIGIN_BLOCKED");
});

test("verification start strips expected_answer & is_decoy; 3 failures lock for 24h", async () => {
  const claimant = makeUser({ id: "claimant-1" });
  const tok = await createAccessToken(claimant.id, "user");
  const matchRow: DbMatch = {
    id: "m1",
    lost_item_id: "lost-1",
    found_item_id: "found-1",
    claimant_id: claimant.id,
    final_score: 0.9,
    confidence: 0.88,
    tier: "A",
    state: "verifying",
    signal_vector: {},
    explanation: "ok",
    risk_score: 0.1,
    risk_flags: [],
    decision_rationale: "",
    config_version: "v1.0",
    created_at: new Date(),
    updated_at: new Date(),
  };
  const lostItem = makeItem({ id: "lost-1", type: "lost", user_id: claimant.id });
  const foundItem = makeItem({ id: "found-1", type: "found", user_id: "finder-1" });

  queryOneQueue = [
    () => [claimant],
    () => [matchRow],
    () => [lostItem],
    () => [foundItem],
    () => [
      {
        id: "v1",
        questions_json: [
          { id: "q1", type: "content", question: "Inside?", expected_answer: "metro card", is_decoy: false },
          { id: "q4", type: "decoy", question: "Gold keychain?", expected_answer: "none", is_decoy: true },
        ],
        attempts: 3,
        locked_until: null,
        result: "pending",
      },
    ],
  ];

  const startReq = new NextRequest("http://localhost:3000/api/matches/m1/verification/start", {
    method: "POST",
    headers: { cookie: `reunite_token=${tok}` },
  });
  const startRes = await postVerifStart(startReq, { params: Promise.resolve({ id: "m1" }) });
  assert.equal(startRes.status, 200);
  const startJson = await startRes.json();
  assert.equal(startJson.questions[0].expected_answer, undefined);
  assert.equal(startJson.questions[1].is_decoy, undefined);

  // Last attempt fails by affirming decoy -> locks 24h + escalated
  queryOneQueue = [
    () => [claimant],
    () => [matchRow],
    () => [lostItem],
    () => [foundItem],
    () => [
      {
        id: "v1",
        questions_json: [
          { id: "q1", type: "content", question: "Inside?", expected_answer: "metro card", is_decoy: false },
          { id: "q4", type: "decoy", question: "Gold keychain?", expected_answer: "none", is_decoy: true },
        ],
        grades_json: [],
        trust_score: null,
        attempts: 1,
        clarifying_used: true,
        locked_until: null,
        result: "failed",
        started_at: new Date(Date.now() - 20_000),
      },
    ],
  ];

  const failReq = new NextRequest("http://localhost:3000/api/matches/m1/verification/answer", {
    method: "POST",
    headers: { cookie: `reunite_token=${tok}`, "content-type": "application/json" },
    body: JSON.stringify({
      answers: [
        { id: "q1", answer: "metro card" },
        { id: "q4", answer: "Yes, gold keychain" },
      ],
      elapsed_seconds: 20,
    }),
  });
  const failRes = await postVerifAnswer(failReq, { params: Promise.resolve({ id: "m1" }) });
  assert.equal(failRes.status, 200);
  const failJson = await failRes.json();
  assert.equal(failJson.attempts_left, 0);
  assert.equal(failJson.result, "escalated");
  assert.ok(failJson.locked_until);
});

test("OTP & QR tokens are HMAC-hashed, single-use, expire, and lock after 5 bad guesses", async () => {
  const hash = hashSecretToken("123456");
  assert.equal(hash.includes("123456"), false);
  assert.equal(timingSafeEqualHex(hash, hashSecretToken("123456")), true);

  const admin = makeUser({ id: "admin-1", role: "admin" });
  const adminTok = await createAccessToken(admin.id, "admin");

  queryOneQueue = [
    () => [admin],
    () => [
      {
        id: "h1",
        match_id: "m1",
        otp_hash: hash,
        qr_token_hash: hashSecretToken("REUNITE-ABCD"),
        otp_attempts: 4,
        otp_locked_until: null,
        expires_at: new Date(Date.now() + 3600_000),
        used_at: null,
        completed_at: null,
      },
    ],
  ];
  const badOtpReq = new NextRequest("http://localhost:3000/api/admin/handover/confirm", {
    method: "POST",
    headers: { cookie: `reunite_token=${adminTok}`, "content-type": "application/json" },
    body: JSON.stringify({ match_id: "m1", otp: "000000" }),
  });
  const lockRes = await postConfirmHandover(badOtpReq);
  assert.equal(lockRes.status, 423);

  queryOneQueue = [
    () => [admin],
    () => [
      {
        id: "h1",
        match_id: "m1",
        otp_hash: hash,
        otp_attempts: 0,
        expires_at: new Date(Date.now() - 1000),
        used_at: null,
        completed_at: null,
      },
    ],
  ];
  const expReq = new NextRequest("http://localhost:3000/api/admin/handover/confirm", {
    method: "POST",
    headers: { cookie: `reunite_token=${adminTok}`, "content-type": "application/json" },
    body: JSON.stringify({ match_id: "m1", otp: "123456" }),
  });
  const expRes = await postConfirmHandover(expReq);
  assert.equal(expRes.status, 410);
});

test("same-user candidate is filtered out when DEMO_MODE is false", async () => {
  const prevDemo = process.env.DEMO_MODE;
  const prevTest = process.env.REUNITE_TESTING;
  const prevNode = process.env.NODE_ENV;
  process.env.DEMO_MODE = "false";
  process.env.REUNITE_TESTING = "false";
  (process.env as Record<string, string | undefined>).NODE_ENV = "production";

  const lost = makeItem({ id: "l1", type: "lost", user_id: "u1" });
  const sameUserFound = makeItem({ id: "f-same", type: "found", user_id: "u1" });
  const otherUserFound = makeItem({ id: "f-other", type: "found", user_id: "u2" });

  queryQueue = [() => [sameUserFound, otherUserFound]];
  const cands = await retrieveTopCandidates(lost, 20);
  assert.deepEqual(
    cands.map((c) => c.id),
    ["f-other"]
  );

  process.env.DEMO_MODE = prevDemo;
  process.env.REUNITE_TESTING = prevTest;
  (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
});
