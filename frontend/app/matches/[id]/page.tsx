"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api";
import type {
  Handover,
  MatchRecord,
  VerificationAnswerResult,
  VerificationQuestion,
  VerificationStart,
} from "@/lib/types";
import { buildItemAltText, formatDateTime, getCategoryLabel, optimizeCloudinaryUrl } from "@/lib/utils";
import { AuthGuard } from "@/components/layout/auth-guard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { CampusMap } from "@/components/items/campus-map";
import { ConfidenceMeter } from "@/components/ai/confidence-meter";
import { SignalRadar } from "@/components/ai/signal-radar";
import { SignalBars } from "@/components/ai/signal-bars";
import { QuestionCard } from "@/components/ai/question-card";
import { HandoverPanel } from "@/components/ai/handover-panel";

function MatchDetailContent() {
  const params = useParams<{ id: string }>();
  const matchId = params.id;
  const qc = useQueryClient();

  const [questions, setQuestions] = useState<VerificationQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [verifOverride, setVerifOverride] = useState<{
    attemptsLeft: number;
    result: string;
    lockedUntil: string | null;
  } | null>(null);
  const [startingVerif, setStartingVerif] = useState(false);
  const [submittingVerif, setSubmittingVerif] = useState(false);
  const [lastGrades, setLastGrades] = useState<VerificationAnswerResult["grades"]>([]);
  const [ephemeralHandover, setEphemeralHandover] = useState<Handover | null>(null);
  const startedAtRef = useRef<number | null>(null);

  const { data: match, isLoading, isError } = useQuery<MatchRecord>({
    queryKey: ["match", matchId],
    queryFn: () => apiFetch<MatchRecord>(`/matches/${matchId}`),
  });

  const attemptsLeft = verifOverride?.attemptsLeft ?? match?.verification?.attempts_left ?? 3;
  const verifResult = verifOverride?.result ?? match?.verification?.result ?? "pending";
  const lockedUntil = verifOverride !== null
    ? verifOverride.lockedUntil
    : (match?.verification?.locked_until || null);

  const isUnlockedForHandover =
    match?.state === "verified" || match?.state === "handover" || match?.state === "closed";

  const { data: handoverData } = useQuery<Handover>({
    queryKey: ["handover", matchId],
    queryFn: () => apiFetch<Handover>(`/matches/${matchId}/handover`),
    enabled: Boolean(isUnlockedForHandover && !match?.handover),
  });

  const handleStartVerification = async () => {
    setStartingVerif(true);
    try {
      const res = await apiFetch<VerificationStart>(`/matches/${matchId}/verification/start`, {
        method: "POST",
      });
      setQuestions(res.questions);
      setVerifOverride({
        attemptsLeft: res.attempts_left,
        result: res.result,
        lockedUntil: res.locked_until || null,
      });
      startedAtRef.current = Date.now();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not start verification.");
    } finally {
      setStartingVerif(false);
    }
  };

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    const unanswered = questions.some((q) => !(answers[q.id] || "").trim());
    if (unanswered) {
      toast.error("Please answer every verification question before submitting.");
      return;
    }
    setSubmittingVerif(true);
    try {
      const elapsedSeconds = startedAtRef.current
        ? Math.max(1, (Date.now() - startedAtRef.current) / 1000)
        : 10;
      const res = await apiFetch<VerificationAnswerResult>(
        `/matches/${matchId}/verification/answer`,
        {
          method: "POST",
          body: JSON.stringify({
            answers: questions.map((q) => ({ id: q.id, answer: answers[q.id] || "" })),
            elapsed_seconds: elapsedSeconds,
          }),
        }
      );
      setVerifOverride({
        attemptsLeft: res.attempts_left,
        result: res.result,
        lockedUntil: res.locked_until || null,
      });
      setLastGrades(res.grades);

      if (res.next === "handover") {
        if (res.handover) {
          setEphemeralHandover(res.handover);
        }
        toast.success("Ownership verified! Handover QR & OTP unlocked.");
      } else if (res.next === "human_review") {
        toast.info("Verification passed — queued for Security Desk confirmation.");
      } else if (res.next === "clarify" && res.clarifying_question) {
        toast.info("Close! Please answer one clarifying question.");
        setQuestions((prev) => [...prev, res.clarifying_question!]);
      } else if (res.next === "locked") {
        toast.error("Verification locked for 24 hours and escalated to Security Desk.");
      } else {
        toast.error(`Verification did not pass (${res.attempts_left} attempt(s) remaining).`);
      }

      await qc.invalidateQueries({ queryKey: ["match", matchId] });
      await qc.invalidateQueries({ queryKey: ["handover", matchId] });
      await qc.invalidateQueries({ queryKey: ["notifications"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not grade verification.");
    } finally {
      setSubmittingVerif(false);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10 space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      </div>
    );
  }

  if (isError || !match) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold">Match not accessible</h1>
        <p className="text-sm text-[var(--muted)]">
          This match does not exist or you are not an involved party.
        </p>
        <Link href="/profile?tab=items">
          <Button variant="primary">Go to My Items</Button>
        </Link>
      </div>
    );
  }

  const baseHandover = match.handover || handoverData;
  const handover =
    baseHandover && ephemeralHandover
      ? {
          ...baseHandover,
          qr_token: baseHandover.qr_token || ephemeralHandover.qr_token,
          otp_code: baseHandover.otp_code || ephemeralHandover.otp_code,
        }
      : baseHandover || ephemeralHandover || undefined;
  const lost = match.lost_item;
  const found = match.found_item;
  const isClaimantOrAdmin = match.viewer_role_in_match !== "finder";

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/profile?tab=items"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--teal)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to My Items
          </Link>
          <h1 className="font-display text-3xl font-bold text-[var(--fg)]">
            Match &amp; Ownership Verification
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={match.state} />
          {match.risk_score > 0.6 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/60 px-3 py-1 text-xs font-bold text-[var(--red)]">
              <AlertTriangle className="h-3.5 w-3.5" /> High Risk Flagged
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Side-by-Side Comparison + Campus Map */}
        <div className="lg:col-span-4 space-y-5">
          <Card>
            <CardHeader>
              <h2 className="font-display text-lg font-bold text-[var(--fg)]">
                Side-by-Side Comparison
              </h2>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              {lost ? (
                <div className="rounded-2xl border border-[var(--amber)]/40 bg-[var(--amber-soft)]/25 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-amber-800 dark:text-amber-300">
                      Lost Report
                    </span>
                    <span className="text-[var(--muted)]">{lost.location_node}</span>
                  </div>
                  {lost.photos[0] && (
                    <Image
                      src={optimizeCloudinaryUrl(lost.photos[0], 600)}
                      alt={buildItemAltText(lost)}
                      width={520}
                      height={224}
                      unoptimized={lost.photos[0].startsWith("data:")}
                      className="h-28 w-full rounded-xl object-cover"
                    />
                  )}
                  <p className="text-sm font-bold text-[var(--fg)]">{lost.title}</p>
                  <p className="text-[var(--muted)]">{lost.description}</p>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-3.5 text-[var(--muted)]">
                  Direct manual claim (no prior lost report attached).
                </div>
              )}

              {found && (
                <div className="rounded-2xl border border-[var(--teal)]/40 bg-[var(--teal-soft)]/25 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-[var(--teal)]">
                      Found Item (Public Profile)
                    </span>
                    <span className="text-[var(--muted)]">{found.location_node}</span>
                  </div>
                  {found.photos[0] && !found.sensitive_photo && found.photo_public ? (
                    <Image
                      src={optimizeCloudinaryUrl(found.photos[0], 600)}
                      alt={buildItemAltText(found)}
                      width={520}
                      height={224}
                      unoptimized={found.photos[0].startsWith("data:")}
                      className="h-28 w-full rounded-xl object-cover"
                    />
                  ) : null}
                  <p className="text-sm font-bold text-[var(--fg)]">{found.title}</p>
                  <p className="text-[var(--muted)]">{found.description}</p>
                  <p className="text-[11px] text-[var(--muted)]">
                    Category: {getCategoryLabel(found.category)} • Found {formatDateTime(found.found_at || found.created_at)}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {found && (
            <CampusMap
              primaryNode={lost?.location_node || found.location_node}
              secondaryNode={lost ? found.location_node : null}
              primaryLabel={lost ? "Lost" : "Found"}
              secondaryLabel="Found"
            />
          )}
        </div>

        {/* MIDDLE COLUMN: Signal Radar, Signal Bars & Explanation */}
        <div className="lg:col-span-4 space-y-5">
          <Card>
            <CardHeader className="space-y-4">
              <ConfidenceMeter confidence={match.confidence} tier={match.tier} />
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs space-y-1">
                <p className="font-bold text-[var(--fg)]">AI Matcher Summary</p>
                <p className="text-[var(--muted)] leading-relaxed">{match.explanation}</p>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {Object.keys(match.signal_vector || {}).length > 0 && (
                <>
                  <SignalRadar signals={match.signal_vector} />
                  <SignalBars signals={match.signal_vector} />
                </>
              )}
              {match.decision_rationale && (
                <p className="border-t border-[var(--border)] pt-3 text-[11px] text-[var(--muted)]">
                  <strong className="text-[var(--fg)]">Decision Log:</strong> {match.decision_rationale}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* RIGHT COLUMN: Verification & Handover Panel */}
        <div className="lg:col-span-4 space-y-5">
          <Card>
            <CardHeader>
              <h2 className="font-display text-lg font-bold text-[var(--fg)]">
                {isUnlockedForHandover ? "Handover Coordination" : "Ownership Verification"}
              </h2>
              <p className="text-xs text-[var(--muted)]">
                {isUnlockedForHandover
                  ? "Use the pickup slot, QR code, and 6-digit OTP below."
                  : "Answer hidden-detail questions to prove ownership."}
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {isUnlockedForHandover && handover ? (
                <HandoverPanel
                  matchId={match.id}
                  matchState={match.state}
                  handover={handover}
                  viewerRole={match.viewer_role_in_match || "claimant"}
                />
              ) : match.state === "needs_review" ? (
                <div className="rounded-2xl border border-[var(--amber)]/40 bg-[var(--amber-soft)]/40 p-4 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-300">
                    <ShieldAlert className="h-5 w-5" />
                    Queued for Security Desk Review
                  </div>
                  <p className="text-[var(--muted)] leading-relaxed">
                    {lockedUntil
                      ? `Verification attempts exhausted (locked until ${formatDateTime(lockedUntil)}).`
                      : "This claim requires Security Desk approval (high-value item, borderline score, or risk check). You will be notified once reviewed."}
                  </p>
                  {match.viewer_role_in_match === "admin" && (
                    <Link href="/admin" className="inline-block pt-2">
                      <Button variant="amber" size="sm">
                        Review in Security Desk Console
                      </Button>
                    </Link>
                  )}
                </div>
              ) : match.state === "rejected" ? (
                <div className="rounded-2xl border border-[var(--red)]/40 bg-rose-50 dark:bg-rose-950/30 p-4 text-xs text-[var(--red)] space-y-1">
                  <p className="font-bold">Match Rejected</p>
                  <p>{match.decision_rationale || "Verification or Security Desk review declined this claim."}</p>
                </div>
              ) : !isClaimantOrAdmin ? (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 text-xs text-[var(--muted)] space-y-2">
                  <p className="font-bold text-[var(--fg)]">Awaiting Owner Verification</p>
                  <p>
                    The potential owner is answering hidden verification questions generated from the details you recorded. You will be alerted as soon as they verify.
                  </p>
                </div>
              ) : lockedUntil && new Date(lockedUntil) > new Date() ? (
                <div className="rounded-2xl border border-[var(--red)]/35 bg-rose-50 dark:bg-rose-950/30 p-4 text-xs text-[var(--red)] space-y-1">
                  <p className="flex items-center gap-1.5 font-bold">
                    <Lock className="h-4 w-4" /> Locked for 24 Hours
                  </p>
                  <p>Too many incorrect verification attempts. Escalated to Security Desk.</p>
                </div>
              ) : questions.length === 0 ? (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[var(--teal)]/25 bg-[var(--teal-soft)]/45 p-4 text-xs space-y-1.5">
                    <p className="flex items-center gap-1.5 font-bold text-[var(--teal)]">
                      <ShieldCheck className="h-4 w-4" /> Adaptive Hidden-Detail Check
                    </p>
                    <p className="text-[var(--muted)]">
                      Our Verification Agent creates questions from the found item&apos;s private profile (plus a decoy check). You have{" "}
                      <strong className="text-[var(--fg)]">{attemptsLeft}</strong> attempt(s).
                    </p>
                  </div>
                  <Button
                    variant="amber"
                    size="lg"
                    className="w-full"
                    disabled={startingVerif}
                    onClick={() => void handleStartVerification()}
                  >
                    {startingVerif ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Start Ownership Verification
                  </Button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSubmitVerification(e)} className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--muted)]">
                      Attempts remaining:{" "}
                      <strong className="text-[var(--fg)]">{attemptsLeft}</strong>
                    </span>
                    {verifResult !== "pending" && (
                      <StatusBadge status={verifResult === "passed" ? "verified" : "verifying"} />
                    )}
                  </div>

                  {questions.map((q, idx) => (
                    <QuestionCard
                      key={q.id}
                      index={idx}
                      question={q}
                      value={answers[q.id] || ""}
                      disabled={submittingVerif}
                      onChange={(val) => setAnswers((prev) => ({ ...prev, [q.id]: val }))}
                    />
                  ))}

                  {lastGrades.length > 0 && (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-[11px] space-y-1">
                      <p className="font-bold text-[var(--fg)]">Previous Grading Feedback:</p>
                      {lastGrades.map((g, idx) => (
                        <p key={g.id} className="text-[var(--muted)]">
                          Q{idx + 1}: {Math.round(g.score * 100)}% — {g.note}
                        </p>
                      ))}
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    className="w-full"
                    disabled={submittingVerif}
                  >
                    {submittingVerif && <Loader2 className="h-4 w-4 animate-spin" />}
                    Submit Answers
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function MatchPage() {
  return (
    <AuthGuard>
      <MatchDetailContent />
    </AuthGuard>
  );
}
