"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  SearchCheck,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { API_BASE } from "@/lib/constants";
import type { ReportDetail, TraceEvent } from "@/lib/types";
import { formatDateTime, getCategoryLabel } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { AgentTimeline } from "@/components/ai/agent-timeline";
import { ConfidenceMeter } from "@/components/ai/confidence-meter";
import { SignalBars } from "@/components/ai/signal-bars";

export default function ReportProcessingPage() {
  const params = useParams<{ id: string }>();
  const reportId = params.id;
  const qc = useQueryClient();

  const [liveEvents, setLiveEvents] = useState<TraceEvent[]>([]);
  const [sseDone, setSseDone] = useState(false);

  const { data: report, isLoading } = useQuery<ReportDetail>({
    queryKey: ["report", reportId],
    queryFn: () => apiFetch<ReportDetail>(`/reports/${reportId}`),
    refetchInterval: sseDone ? false : 2500,
  });

  useEffect(() => {
    if (!reportId) return;
    const url = `${API_BASE}/reports/${reportId}/trace`;
    const es = new EventSource(url, { withCredentials: true });

    const handleEvt = (e: MessageEvent) => {
      try {
        const parsed = JSON.parse(e.data) as TraceEvent;
        setLiveEvents((prev) => {
          const exists = prev.some(
            (x) =>
              x.event === parsed.event &&
              x.agent === parsed.agent &&
              x.status === parsed.status &&
              x.started_at === parsed.started_at
          );
          return exists ? prev : [...prev, parsed];
        });
        if (parsed.event === "pipeline.completed") {
          setSseDone(true);
          void qc.invalidateQueries({ queryKey: ["report", reportId] });
          void qc.invalidateQueries({ queryKey: ["notifications"] });
          void qc.invalidateQueries({ queryKey: ["stats"] });
          es.close();
        }
      } catch {
        // ignore parse errors
      }
    };

    const evtTypes = [
      "agent.started",
      "agent.progress",
      "agent.completed",
      "pipeline.completed",
    ];
    for (const t of evtTypes) {
      es.addEventListener(t, handleEvt);
    }

    return () => {
      es.close();
    };
  }, [reportId, qc]);

  const mergedEvents =
    liveEvents.length >= (report?.trace?.length ?? 0)
      ? liveEvents
      : report?.trace || [];
  const isFinished =
    sseDone ||
    Boolean(report?.completed) ||
    mergedEvents.some((e) => e.event === "pipeline.completed");

  if (isLoading && !report) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 space-y-6">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-6 lg:grid-cols-12">
          <Skeleton className="h-96 lg:col-span-7" />
          <Skeleton className="h-96 lg:col-span-5" />
        </div>
      </div>
    );
  }

  const item = report?.item;
  const matches = report?.matches || [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--teal-soft)] px-3 py-0.5 text-xs font-bold text-[var(--teal)]">
              <Cpu className="h-3.5 w-3.5" />
              Live Multi-Agent Pipeline
            </span>
            {report?.mock_mode && (
              <span className="rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                Offline AI Mode
              </span>
            )}
          </div>
          <h1 className="mt-2 font-display text-3xl font-bold text-[var(--fg)]">
            {isFinished
              ? matches.length > 0
                ? `${matches.length} Possible Match${matches.length > 1 ? "es" : ""} Found!`
                : "Added to Campus Watch-List"
              : "Analyzing your report..."}
          </h1>
        </div>
        {item && <StatusBadge status={item.status} />}
      </div>

      {/* Results Banner when completed */}
      {isFinished && item && (
        <Card
          className={`border-2 ${
            matches.length > 0
              ? "border-[var(--green)]/40 bg-emerald-50/40 dark:bg-emerald-950/20"
              : "border-[var(--teal)]/35 bg-[var(--teal-soft)]/30"
          }`}
        >
          <CardContent className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-display text-lg font-bold text-[var(--fg)]">
                {matches.length > 0 ? (
                  <>
                    <CheckCircle2 className="h-5 w-5 text-[var(--green)]" />
                    AI found {matches.length} candidate match(es)
                  </>
                ) : (
                  <>
                    <SearchCheck className="h-5 w-5 text-[var(--teal)]" />
                    No match right now — your item is listed publicly
                  </>
                )}
              </div>
              <p className="text-sm text-[var(--muted)]">
                {matches.length > 0
                  ? "Review the signal breakdown below and verify ownership to unlock Security Desk handover."
                  : `We didn't find a match right now. Your item has been added to the ${
                      item.type === "lost" ? "Lost" : "Found"
                    } section and our agents will keep watching. We'll notify you the moment something matches.`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <Link href={`/${item.type}/${item.id}`}>
                <Button variant="outline">
                  <Eye className="h-4 w-4" /> View my listing
                </Button>
              </Link>
              {matches.length === 0 && (
                <Link href="/">
                  <Button variant="primary">Back home</Button>
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Split: Trace Timeline + Live Item Profile */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                  Live Agent Trace
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Real-time Server-Sent Events (SSE) streamed from the orchestrator.
                </p>
              </div>
              {!isFinished && (
                <Loader2 className="h-5 w-5 animate-spin text-[var(--teal)]" />
              )}
            </CardHeader>
            <CardContent>
              <AgentTimeline events={mergedEvents} />
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-5 space-y-6">
          {item && (
            <Card>
              <CardHeader>
                <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                  Canonical Item Profile
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Extracted &amp; normalized by Intake + Vision + Entity Resolution.
                </p>
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                {item.photos[0] && (
                  <Image
                    src={item.photos[0]}
                    alt={item.title}
                    width={640}
                    height={320}
                    unoptimized
                    className="h-40 w-full rounded-xl object-cover border border-[var(--border)]"
                  />
                )}
                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                  <div>
                    <span className="text-[var(--muted)]">Category</span>
                    <p className="font-bold text-[var(--fg)]">
                      {getCategoryLabel(item.category)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Color / Brand</span>
                    <p className="font-bold capitalize text-[var(--fg)]">
                      {item.color || "—"} {item.brand ? `• ${item.brand}` : ""}
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Location Node</span>
                    <p className="font-bold text-[var(--fg)]">{item.location_node}</p>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Value Tier</span>
                    <p className="font-bold capitalize text-[var(--fg)]">{item.value_tier}</p>
                  </div>
                </div>

                {item.hidden_profile && (
                  <div className="rounded-xl border border-[var(--teal)]/25 bg-[var(--teal-soft)]/40 p-3 space-y-1">
                    <p className="font-bold text-[var(--teal)]">
                      Private Verification Attributes (Owner-only)
                    </p>
                    <p className="text-[var(--muted)]">
                      Marks:{" "}
                      {((item.hidden_profile.marks as string[]) || []).join(", ") || "None"}
                    </p>
                    <p className="text-[var(--muted)]">
                      Contents:{" "}
                      {((item.hidden_profile.contents as string[]) || []).join(", ") || "None"}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Match Cards */}
      {matches.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
            Candidate Matches
          </h2>
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {matches.map((m) => {
              const matchedItem = item?.type === "lost" ? m.found_item : m.lost_item;
              const hidePhoto =
                matchedItem?.type === "found" &&
                (matchedItem.sensitive_photo || !matchedItem.photo_public || matchedItem.photos.length === 0);

              return (
                <Card key={m.id} className="flex flex-col justify-between">
                  <CardHeader className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <ConfidenceMeter confidence={m.confidence} tier={m.tier} />
                      <StatusBadge status={m.state} />
                    </div>

                    {matchedItem && (
                      <div className="rounded-2xl border border-[var(--teal)]/30 bg-[var(--teal-soft)]/25 p-3.5 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold uppercase tracking-wider text-[11px] text-[var(--teal)]">
                            Matched {matchedItem.type === "found" ? "Found Item" : "Lost Item"} Info
                          </span>
                          <Link
                            href={`/${matchedItem.type}/${matchedItem.id}`}
                            className="font-semibold text-[var(--teal)] hover:underline"
                          >
                            View listing →
                          </Link>
                        </div>

                        {matchedItem.photos[0] && !hidePhoto ? (
                          <Image
                            src={matchedItem.photos[0]}
                            alt={matchedItem.title}
                            width={520}
                            height={256}
                            unoptimized
                            className="h-32 w-full rounded-xl object-cover border border-[var(--border)] bg-[var(--card)]"
                          />
                        ) : hidePhoto ? (
                          <div className="flex h-20 items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] text-[11px] text-[var(--muted)]">
                            <EyeOff className="h-3.5 w-3.5" /> Photo hidden for privacy
                          </div>
                        ) : null}

                        <div>
                          <p className="font-display text-base font-bold text-[var(--fg)]">
                            {matchedItem.title}
                          </p>
                          <p className="mt-0.5 text-[var(--muted)] line-clamp-2">
                            {matchedItem.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--muted)]">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3 text-[var(--teal)]" />
                            {matchedItem.location_node}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-[var(--teal)]" />
                            {formatDateTime(matchedItem.found_at || matchedItem.time_to || matchedItem.created_at)}
                          </span>
                          {matchedItem.item_holder && (
                            <span className="capitalize">
                              Holder: {matchedItem.item_holder.replace("_", " ")}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <p className="text-sm text-[var(--fg)]/90 leading-relaxed">
                      {m.explanation}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <SignalBars signals={m.signal_vector} compact />
                    <Link href={`/matches/${m.id}`} className="block pt-2">
                      <Button variant="amber" className="w-full">
                        View match &amp; verify <ArrowRight className="h-4 w-4" />
                      </Button>
                    </Link>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
