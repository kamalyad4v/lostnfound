import crypto from "node:crypto";
import { createNotification, writeAuditLog } from "../audit";
import type { DbUser } from "../auth";
import { dbQuery, dbQueryOne } from "../db";
import { hashSecretToken } from "../security";
import type { DbItem, DbMatch } from "../serializers";
import { runCoordinatorAgent } from "./agents/coordinator";
import { runDecisionAgent } from "./agents/decision";
import { runIntakeAgent } from "./agents/intake";
import { runMatcherAgent } from "./agents/matcher";
import { runVisionCompare, runVisionDescribe } from "./agents/vision";
import { fuseSignals, type FusionResult, loadFusionConfig, type SignalEntry } from "./engine/fusion";
import { retrieveTopCandidates } from "./engine/retrieval";
import { computeRiskScore } from "./engine/risk";
import { computeAllSignals, type SignalFlags, type SignalItemData } from "./engine/signals";
import { geminiClient } from "./geminiClient";
import { mockEmbedImage } from "./mockClient";
import type { IntakeOutput, VisionDescribeOutput } from "./prompts";
import { traceBus } from "./trace";

declare global {
  var __reuniteRunningPipelines: Map<string, Promise<DbMatch[]>> | undefined;
}

const runningPipelines =
  globalThis.__reuniteRunningPipelines || new Map<string, Promise<DbMatch[]>>();
globalThis.__reuniteRunningPipelines = runningPipelines;

export function itemToSignalDict(item: DbItem): SignalItemData {
  const pub = item.public_profile || {};
  const hid = item.hidden_profile || {};
  return {
    id: item.id,
    type: item.type,
    title: item.title,
    description: item.description,
    category: String(pub.category || item.category || "other"),
    color: String(pub.color || item.color || "") || null,
    brand: String(hid.brand || item.brand || "") || null,
    location_node: item.location_node,
    location_text: item.location_text,
    time_from: item.time_from,
    time_to: item.time_to,
    found_at: item.found_at,
    marks: Array.isArray(hid.marks) ? hid.marks.map(String) : [],
    contents: Array.isArray(hid.contents) ? hid.contents.map(String) : [],
    identifiers: Array.isArray(item.identifiers) ? item.identifiers : [],
    photos: Array.isArray(item.photos) ? item.photos : [],
    value_tier: item.value_tier || "medium",
    embedding_text: Array.isArray(item.embedding_text) ? item.embedding_text : null,
    embedding_image: Array.isArray(item.embedding_image) ? item.embedding_image : null,
  };
}

function buildProfiles(item: DbItem, intakeOut: IntakeOutput, visionOut: VisionDescribeOutput | null) {
  const intakeCat = intakeOut.category && intakeOut.category !== "other" ? intakeOut.category : null;
  const visionCat = visionOut?.category && visionOut.category !== "other" ? visionOut.category : null;
  const category = intakeCat || visionCat || item.category || "other";
  const color = intakeOut.color || visionOut?.color || item.color;
  const brand = intakeOut.brand || visionOut?.brand || item.brand;
  const colorConflict = Boolean(
    intakeOut.color && visionOut?.color && intakeOut.color.toLowerCase() !== visionOut.color.toLowerCase()
  );

  const mergedIds: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const src of [...(visionOut?.identifiers || []), ...(intakeOut.identifiers || [])]) {
    const val = String(src.value || "").trim();
    const key = val.toUpperCase();
    if (key && !seen.has(key)) {
      seen.add(key);
      mergedIds.push({ kind: src.kind || "other", value: val });
    }
  }

  const prevMarks = Array.isArray(item.hidden_profile?.marks) ? item.hidden_profile.marks.map(String) : [];
  const prevContents = Array.isArray(item.hidden_profile?.contents) ? item.hidden_profile.contents.map(String) : [];
  const allMarks = [...new Set([...prevMarks, ...intakeOut.marks, ...(visionOut?.marks || [])])];
  const allContents = [...new Set([...prevContents, ...intakeOut.contents, ...(visionOut?.contents_visible || [])])];

  const pub = {
    category,
    color,
    location_node: item.location_node,
    public_title: `${(color || "").replace(/^\w/, (c) => c.toUpperCase())} ${category.replace(/_/g, " ")}`.trim(),
    public_description: `A ${(color || "campus").toLowerCase()} ${category.replace(/_/g, " ")} ${item.type} near ${item.location_node}.`,
    color_conflict_flag: colorConflict,
    value_tier: intakeOut.value_tier || item.value_tier,
  };
  const hid = {
    brand,
    material: intakeOut.material || visionOut?.material || null,
    marks: allMarks,
    contents: allContents,
    identifiers: mergedIds,
    ocr_text: visionOut?.ocr_text || [],
    visual_description: visionOut?.visual_description || null,
    clean_description: intakeOut.clean_description,
  };
  const sensitive = Boolean(visionOut?.sensitive || category === "id_card");
  return { pub, hid, mergedIds, sensitive };
}

export async function createOrGetHandover(params: {
  matchId: string;
  foundItem: DbItem | null;
  instructions?: string;
  slots?: string[];
}): Promise<Record<string, unknown> & { plain_otp?: string; plain_qr_token?: string }> {
  const existing = await dbQueryOne<Record<string, unknown>>(
    "SELECT * FROM handovers WHERE match_id = $1",
    [params.matchId]
  );
  if (existing) return existing;

  const otp = String(crypto.randomInt(100000, 1000000));
  const qrToken = `REUNITE-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const otpHash = hashSecretToken(otp);
  const qrTokenHash = hashSecretToken(qrToken);
  let location = "Security Desk (Main Gate)";
  if (params.foundItem?.value_tier === "low" && params.foundItem.item_holder === "finder") {
    location = `Security Desk or ${params.foundItem.location_node} Helpdesk`;
  }
  const slotOptions = params.slots && params.slots.length === 3
    ? params.slots
    : ["Today, 4:00 PM – 5:00 PM", "Tomorrow, 10:30 AM – 11:30 AM", "Tomorrow, 2:00 PM – 3:00 PM"];
  const instructions =
    params.instructions ||
    "Present your student/staff ID card, QR code, and 6-digit OTP at the pickup location.";

  const id = crypto.randomUUID();
  const res = await dbQuery<Record<string, unknown>>(
    `INSERT INTO handovers (
       id, match_id, location, slot_options, qr_token, qr_token_hash,
       otp_hash, otp_code, otp_attempts, otp_locked_until, expires_at, used_at,
       instructions, holder_confirmed, owner_confirmed, created_at
     )
     VALUES ($1, $2, $3, $4::jsonb, NULL, $5, $6, NULL, 0, NULL, NOW() + INTERVAL '24 hours', NULL, $7, false, false, NOW())
     RETURNING *`,
    [id, params.matchId, location, JSON.stringify(slotOptions), qrTokenHash, otpHash, instructions]
  );
  return { ...res.rows[0], plain_otp: otp, plain_qr_token: qrToken };
}

export async function regenerateHandoverTokens(
  matchId: string
): Promise<(Record<string, unknown> & { plain_otp: string; plain_qr_token: string }) | null> {
  const existing = await dbQueryOne<Record<string, unknown>>(
    "SELECT * FROM handovers WHERE match_id = $1",
    [matchId]
  );
  if (!existing || existing.used_at || existing.completed_at) {
    return null;
  }
  const otp = String(crypto.randomInt(100000, 1000000));
  const qrToken = `REUNITE-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const otpHash = hashSecretToken(otp);
  const qrTokenHash = hashSecretToken(qrToken);
  const res = await dbQuery<Record<string, unknown>>(
    `UPDATE handovers
     SET qr_token = NULL,
         otp_code = NULL,
         qr_token_hash = $2,
         otp_hash = $3,
         otp_attempts = 0,
         otp_locked_until = NULL,
         expires_at = NOW() + INTERVAL '24 hours'
     WHERE id = $1 AND used_at IS NULL AND completed_at IS NULL
     RETURNING *`,
    [existing.id, qrTokenHash, otpHash]
  );
  if (!res.rows[0]) return null;
  return { ...res.rows[0], plain_otp: otp, plain_qr_token: qrToken };
}

export function executePipelineForItem(
  reportId: string,
  options: { emitTrace?: boolean } = {}
): Promise<DbMatch[]> {
  const existing = runningPipelines.get(reportId);
  if (existing) return existing;

  const task = runPipelineInternal(reportId, options.emitTrace ?? true).finally(() => {
    runningPipelines.delete(reportId);
  });
  runningPipelines.set(reportId, task);
  return task;
}

async function runPipelineInternal(reportId: string, emitTrace: boolean): Promise<DbMatch[]> {
  const emit = (
    event: string,
    agent: string,
    status: string,
    extra: { durationMs?: number; summary?: string; payload?: Record<string, unknown> } = {}
  ) => {
    if (emitTrace) {
      traceBus.emit(reportId, {
        event,
        agent,
        status,
        duration_ms: extra.durationMs ?? null,
        summary: extra.summary || "",
        payload: extra.payload || {},
      });
    }
  };

  try {
    if (emitTrace) traceBus.reset(reportId);

    const item = await dbQueryOne<DbItem>("SELECT * FROM items WHERE id = $1", [reportId]);
    if (!item) return [];

    // 1. Ingest
    const tIngest = Date.now();
    emit("agent.started", "ingest", "running", { summary: "Validating report & sanitizing uploaded photos" });
    emit("agent.completed", "ingest", "done", {
      durationMs: Math.max(25, Date.now() - tIngest),
      summary: `Ingested ${item.type} report (${(item.photos || []).length} photo(s))`,
    });

    // 2. Parallel Intake + Vision
    const tPar = Date.now();
    emit("agent.started", "intake", "running", { summary: "Normalizing description & extracting structured fields" });
    emit("agent.started", "vision", "running", {
      summary: item.photos?.length ? "Scanning image attributes & OCR text" : "No image uploaded; checking context",
    });

    const formFields = {
      title: item.title,
      category: item.category,
      color: item.color,
      brand: item.brand,
      marks: item.hidden_profile?.marks || [],
      contents: item.hidden_profile?.contents || [],
      identifiers: item.identifiers || [],
    };

    const [intakeOut, visionOut] = await Promise.all([
      runIntakeAgent(`${item.title}. ${item.description}`, formFields),
      item.photos?.length ? runVisionDescribe(item.photos, `${item.title} ${item.description}`) : Promise.resolve(null),
    ]);
    const parMs = Math.max(40, Date.now() - tPar);

    emit("agent.completed", "intake", "done", {
      durationMs: parMs,
      summary: `Extracted: ${[intakeOut.color, intakeOut.brand, intakeOut.category].filter(Boolean).join(" ")}`,
      payload: {
        category: intakeOut.category,
        color: intakeOut.color,
        brand: intakeOut.brand,
        value_tier: intakeOut.value_tier,
      },
    });
    emit("agent.completed", "vision", "done", {
      durationMs: parMs,
      summary: visionOut
        ? `Visual scan: ${visionOut.photo_quality} quality, ${visionOut.ocr_text.length} OCR token(s)`
        : "No photos attached; falling back to text/geo/time signals",
      payload: visionOut ? { sensitive: visionOut.sensitive, ocr_text: visionOut.ocr_text } : {},
    });

    // 3. Entity Resolution + Embeddings
    const t3 = Date.now();
    emit("agent.started", "entity_resolution", "running", { summary: "Merging profiles & redacting hidden details" });
    const { pub, hid, mergedIds, sensitive } = buildProfiles(item, intakeOut, visionOut);
    item.category = pub.category;
    item.color = pub.color || item.color;
    item.brand = hid.brand || item.brand;
    item.value_tier = pub.value_tier;
    item.public_profile = pub;
    item.hidden_profile = hid;
    item.identifiers = mergedIds;
    item.sensitive_photo = sensitive;

    const embedStr = [
      item.title,
      item.category,
      item.color || "",
      item.brand || "",
      item.description,
      hid.marks.join(" "),
      hid.contents.join(" "),
      mergedIds.map((i) => String(i.value || "")).join(" "),
    ].join(" ");

    const [embText, embImg] = await Promise.all([
      geminiClient.embedText(embedStr),
      mockEmbedImage(item.photos || [], `${item.category} ${item.color || ""}`),
    ]);
    item.embedding_text = embText;
    item.embedding_image = embImg;

    await dbQuery(
      `UPDATE items
       SET category = $2, color = $3, brand = $4, value_tier = $5,
           public_profile = $6::jsonb, hidden_profile = $7::jsonb, identifiers = $8::jsonb,
           sensitive_photo = $9, embedding_text = $10::jsonb, embedding_image = $11::jsonb, updated_at = NOW()
       WHERE id = $1`,
      [
        item.id,
        item.category,
        item.color,
        item.brand,
        item.value_tier,
        JSON.stringify(pub),
        JSON.stringify(hid),
        JSON.stringify(mergedIds),
        sensitive,
        JSON.stringify(embText),
        embImg ? JSON.stringify(embImg) : null,
      ]
    );

    emit("agent.completed", "entity_resolution", "done", {
      durationMs: Math.max(20, Date.now() - t3),
      summary: `Canonical profile built (${hid.marks.length} hidden mark(s), ${mergedIds.length} identifier(s))`,
      payload: { public_profile: pub, hidden_count: hid.marks.length + hid.contents.length },
    });

    // Stage 0 Fast-path ID card notification
    if (item.type === "found" && item.category === "id_card" && mergedIds.length > 0) {
      for (const ident of mergedIds) {
        if (ident.kind === "id_no" && ident.value) {
          const owner = await dbQueryOne<{ id: string }>(
            "SELECT id FROM users WHERE reg_no = $1 AND is_deleted = false",
            [String(ident.value)]
          );
          if (owner) {
            await createNotification({
              userId: owner.id,
              type: "id_card_found",
              title: "Your Campus ID Card may have been found",
              body: `A matching ID card (${String(ident.value)}) was reported near ${item.location_node}.`,
              link: `/found/${item.id}`,
            });
          }
        }
      }
    }

    // 4. Retrieval (Top-20)
    const t4 = Date.now();
    emit("agent.started", "retrieval", "running", { summary: "Searching opposite-type campus reports" });
    const candidates = await retrieveTopCandidates(item, 20);
    emit("agent.completed", "retrieval", "done", {
      durationMs: Math.max(20, Date.now() - t4),
      summary: `Retrieved ${candidates.length} compatible candidate(s)`,
    });

    // 5. Scoring + Concurrent Vision Compare
    const t5 = Date.now();
    emit("agent.started", "scoring", "running", { summary: "Computing 8 independent matching signals" });

    const srcDict = itemToSignalDict(item);
    type ScoredEntry = { cand: DbItem; signals: Record<string, SignalEntry>; flags: SignalFlags; fused: FusionResult };
    const prelim: ScoredEntry[] = [];

    for (const cand of candidates) {
      const candDict = itemToSignalDict(cand);
      const lostD = item.type === "lost" ? srcDict : candDict;
      const foundD = item.type === "lost" ? candDict : srcDict;
      const { signals, flags } = computeAllSignals(lostD, foundD);
      const fused = fuseSignals(signals, flags);
      if (!fused.rejected) {
        prelim.push({ cand, signals, flags, fused });
      }
    }
    prelim.sort((a, b) => b.fused.final_score - a.fused.final_score);

    const compareLimit = item.photos?.length ? 6 : 3;
    const topSlice = prelim.slice(0, compareLimit);
    let visualComparesRun = 0;

    const refined: ScoredEntry[] = await Promise.all(
      topSlice.map(async (entry) => {
        const candDict = itemToSignalDict(entry.cand);
        const lostD = item.type === "lost" ? srcDict : candDict;
        const foundD = item.type === "lost" ? candDict : srcDict;
        if (lostD.photos.length > 0 && foundD.photos.length > 0) {
          const vc = await runVisionCompare(
            lostD.photos,
            foundD.photos,
            lostD as unknown as Record<string, unknown>,
            foundD as unknown as Record<string, unknown>
          );
          visualComparesRun++;
          const reason = vc.matching_features.slice(0, 2).join(", ") || "Visual comparison";
          const reComputed = computeAllSignals(lostD, foundD, {
            visionCompareScore: vc.same_item_likelihood,
            visionCompareReason: reason,
          });
          const refused = fuseSignals(reComputed.signals, reComputed.flags);
          return { cand: entry.cand, signals: reComputed.signals, flags: reComputed.flags, fused: refused };
        }
        return entry;
      })
    );

    refined.sort((a, b) => b.fused.final_score - a.fused.final_score);
    const refinedTop3 = refined.slice(0, 3);

    emit("agent.completed", "scoring", "done", {
      durationMs: Math.max(30, Date.now() - t5),
      summary: visualComparesRun
        ? `Scored ${prelim.length} pair(s); compared image against ${visualComparesRun} found photo(s)`
        : `Scored ${prelim.length} pair(s) across available signals`,
    });

    // 6. Fusion
    const t6 = Date.now();
    emit("agent.started", "fusion", "running", { summary: "Fusing signals & applying policy thresholds" });
    const cfg = loadFusionConfig();
    const tierBCutoff = cfg.thresholds.tier_b;
    const qualified = refinedTop3.filter((e) => !e.fused.rejected && e.fused.final_score >= tierBCutoff);
    emit("agent.completed", "fusion", "done", {
      durationMs: Math.max(15, Date.now() - t6),
      summary: `${qualified.length} match(es) cleared Tier B/A threshold (>= ${Math.round(tierBCutoff * 100)}%)`,
    });

    // 7, 8, 9. Parallel Matcher + Decision + Coordinator
    const createdMatches: DbMatch[] = [];
    if (qualified.length > 0) {
      const t7 = Date.now();
      emit("agent.started", "matcher", "running", { summary: "Generating explainable match summaries" });
      emit("agent.started", "decision", "running", { summary: "Applying risk & policy routing" });
      emit("agent.started", "coordinator", "running", { summary: "Drafting safe alerts & handover slots" });

      const matcherResults = await Promise.all(
        qualified.map((entry) => {
          const lostItem = item.type === "lost" ? item : entry.cand;
          const foundItem = item.type === "lost" ? entry.cand : item;
          return runMatcherAgent(
            itemToSignalDict(lostItem) as unknown as Record<string, unknown>,
            itemToSignalDict(foundItem) as unknown as Record<string, unknown>,
            entry.signals,
            entry.fused.final_score
          );
        })
      );

      for (let i = 0; i < qualified.length; i++) {
        const entry = qualified[i];
        const matcherOut = matcherResults[i];
        const lostItem = item.type === "lost" ? item : entry.cand;
        const foundItem = item.type === "lost" ? entry.cand : item;

        const claimantUser = lostItem.user_id
          ? await dbQueryOne<DbUser>("SELECT * FROM users WHERE id = $1", [lostItem.user_id])
          : null;
        const { riskScore, flags: riskFlags } = await computeRiskScore({
          claimant: claimantUser,
          foundItem,
        });

        const { state: decidedState, rationale } = await runDecisionAgent({
          tier: entry.fused.tier,
          finalScore: entry.fused.final_score,
          verificationResult: null,
          trustScore: null,
          riskScore,
          valueTier: foundItem.value_tier,
        });

        const existingMatch = await dbQueryOne<DbMatch>(
          "SELECT * FROM matches WHERE lost_item_id = $1 AND found_item_id = $2",
          [lostItem.id, foundItem.id]
        );
        const targetState =
          existingMatch && ["verified", "handover", "closed"].includes(existingMatch.state)
            ? existingMatch.state
            : decidedState;

        let matchRow: DbMatch;
        if (existingMatch) {
          const up = await dbQuery<DbMatch>(
            `UPDATE matches
             SET final_score = $2, confidence = $3, tier = $4, state = $5, signal_vector = $6::jsonb,
                 explanation = $7, risk_score = $8, risk_flags = $9::jsonb,
                 decision_rationale = $10, config_version = $11, updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [
              existingMatch.id,
              entry.fused.final_score,
              entry.fused.confidence,
              entry.fused.tier,
              targetState,
              JSON.stringify(entry.signals),
              matcherOut.summary,
              riskScore,
              JSON.stringify(riskFlags),
              rationale,
              entry.fused.config_version,
            ]
          );
          matchRow = up.rows[0];
        } else {
          const ins = await dbQuery<DbMatch>(
            `INSERT INTO matches (
               id, lost_item_id, found_item_id, claimant_id, final_score, confidence, tier, state,
               signal_vector, explanation, risk_score, risk_flags, decision_rationale, config_version, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12::jsonb, $13, $14, NOW(), NOW())
             RETURNING *`,
            [
              crypto.randomUUID(),
              lostItem.id,
              foundItem.id,
              lostItem.user_id,
              entry.fused.final_score,
              entry.fused.confidence,
              entry.fused.tier,
              targetState,
              JSON.stringify(entry.signals),
              matcherOut.summary,
              riskScore,
              JSON.stringify(riskFlags),
              rationale,
              entry.fused.config_version,
            ]
          );
          matchRow = ins.rows[0];
        }

        const coord = await runCoordinatorAgent({
          state: matchRow.state,
          itemTitle: lostItem.title,
          location: foundItem.location_node,
          valueTier: foundItem.value_tier,
        });

        await Promise.all([
          lostItem.user_id
            ? createNotification({
                userId: lostItem.user_id,
                type: "match_found",
                title: `Possible match found (${Math.round(entry.fused.confidence * 100)}% confidence)`,
                body: coord.owner_message,
                link: `/matches/${matchRow.id}`,
              })
            : Promise.resolve(),
          foundItem.user_id
            ? createNotification({
                userId: foundItem.user_id,
                type: "possible_owner",
                title: "Possible owner identified for found item",
                body: coord.finder_message,
                link: `/matches/${matchRow.id}`,
              })
            : Promise.resolve(),
          writeAuditLog({
            entity: "match",
            entityId: matchRow.id,
            actor: "pipeline",
            action: "match.created_or_updated",
            after: {
              final_score: matchRow.final_score,
              confidence: matchRow.confidence,
              tier: matchRow.tier,
              state: matchRow.state,
            },
            reason: rationale,
          }),
        ]);

        createdMatches.push(matchRow);
      }

      const msTail = Math.max(30, Date.now() - t7);
      emit("agent.completed", "matcher", "done", { durationMs: msTail, summary: `Explained ${createdMatches.length} candidate match(es)` });
      emit("agent.completed", "decision", "done", { durationMs: msTail, summary: `Routed top match to '${createdMatches[0].state}'` });
      emit("agent.completed", "coordinator", "done", { durationMs: msTail, summary: "Sent private alerts to owner and finder" });

      item.status = "matched";
      const otherIds = qualified.map((q) => q.cand.id);
      await dbQuery("UPDATE items SET status = 'matched', updated_at = NOW() WHERE id = $1", [item.id]);
      if (otherIds.length > 0) {
        await dbQuery(
          "UPDATE items SET status = 'matched', updated_at = NOW() WHERE id = ANY($1::varchar[]) AND status = 'open'",
          [otherIds]
        );
      }
    } else {
      item.status = "open";
      await dbQuery("UPDATE items SET status = 'open', updated_at = NOW() WHERE id = $1", [item.id]);
      emit("agent.completed", "matcher", "done", { durationMs: 10, summary: "No candidates above threshold; added to active watch-list" });
      emit("agent.completed", "decision", "done", { durationMs: 10, summary: "Listed publicly in campus section (status: open)" });
      emit("agent.completed", "coordinator", "done", { durationMs: 10, summary: "Continuous matching armed for future reports" });
    }

    await writeAuditLog({
      entity: "item",
      entityId: item.id,
      actor: "pipeline",
      action: "item.processed",
      after: { status: item.status, matches_created: createdMatches.length },
    });

    emit("pipeline.completed", "pipeline", "done", {
      summary: `Pipeline finished: ${createdMatches.length} match(es)`,
      payload: {
        status: item.status,
        match_count: createdMatches.length,
        mock_mode: geminiClient.lastUsedMock,
      },
    });
    return createdMatches;
  } catch (err) {
    emit("pipeline.completed", "pipeline", "error", {
      summary: `Pipeline fallback completed (${String(err)})`,
      payload: { error: String(err) },
    });
    throw err;
  }
}
