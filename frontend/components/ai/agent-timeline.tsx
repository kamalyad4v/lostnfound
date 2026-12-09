"use client";

import { CheckCircle2, Circle, Cpu, Loader2, Sparkles } from "lucide-react";
import type { TraceEvent } from "@/lib/types";

interface StageMeta {
  id: string;
  label: string;
  parallelGroup?: boolean;
}

const STAGES: StageMeta[] = [
  { id: "ingest", label: "1. Ingest & Media Normalization" },
  { id: "intake", label: "2a. Intake Agent (Text → Fields)", parallelGroup: true },
  { id: "vision", label: "2b. Vision Agent (Photo + OCR)", parallelGroup: true },
  { id: "entity_resolution", label: "3. Entity Resolution & Redaction" },
  { id: "retrieval", label: "4. Candidate Retrieval (Top-20)" },
  { id: "scoring", label: "5. 8-Signal Scoring + Vision Compare" },
  { id: "fusion", label: "6. Deterministic Fusion & Tiers" },
  { id: "matcher", label: "7. Matcher Explanation Agent" },
  { id: "decision", label: "8. Risk & Decision Routing" },
  { id: "coordinator", label: "9. Coordinator & Notifications" },
];

export function AgentTimeline({ events }: { events: TraceEvent[] }) {
  const byAgent = new Map<string, TraceEvent>();
  for (const evt of events) {
    byAgent.set(evt.agent, evt);
  }

  const renderNode = (stage: StageMeta) => {
    const evt = byAgent.get(stage.id);
    const status = evt?.status || "pending";
    return (
      <div
        key={stage.id}
        className={`flex items-start gap-3 rounded-2xl border p-3.5 transition-all ${
          status === "running"
            ? "border-[var(--teal)] bg-[var(--teal-soft)]/60 shadow-xs"
            : status === "done"
            ? "border-[var(--border)] bg-[var(--card)]"
            : "border-[var(--border)]/60 bg-[var(--bg)]/70 opacity-75"
        }`}
      >
        <div className="mt-0.5 shrink-0">
          {status === "done" ? (
            <CheckCircle2 className="h-5 w-5 text-[var(--green)]" />
          ) : status === "running" ? (
            <Loader2 className="h-5 w-5 animate-spin text-[var(--teal)]" />
          ) : (
            <Circle className="h-5 w-5 text-[var(--muted)]/50" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-[var(--fg)]">{stage.label}</p>
            {evt?.duration_ms !== undefined && evt?.duration_ms !== null && (
              <span className="shrink-0 rounded-full bg-[var(--bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--muted)] border border-[var(--border)]">
                {evt.duration_ms} ms
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {evt?.summary || "Waiting in pipeline queue..."}
          </p>
        </div>
      </div>
    );
  };

  const completed = events.some((e) => e.event === "pipeline.completed");
  const milestoneText = completed
    ? "Multi-agent AI matching pipeline completed."
    : byAgent.get("scoring")?.status === "running"
    ? "Computing multi-signal matches."
    : events.length > 0
    ? "Multi-agent AI analysis started."
    : "";

  return (
    <div role="region" aria-label="AI matching pipeline progress" className="space-y-2.5">
      {milestoneText && (
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {milestoneText}
        </p>
      )}
      {renderNode(STAGES[0])}

      {/* Parallel Extraction Box */}
      <div className="rounded-2xl border border-dashed border-[var(--teal)]/45 bg-[var(--teal-soft)]/20 p-3 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--teal)]">
          <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
          Parallel Extraction (Promise.all)
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {renderNode(STAGES[1])}
          {renderNode(STAGES[2])}
        </div>
      </div>

      {STAGES.slice(3).map(renderNode)}

      {events.some((e) => e.event === "pipeline.completed") && (
        <div className="flex items-center gap-2 rounded-2xl bg-emerald-100/80 dark:bg-emerald-950/50 px-4 py-2.5 text-xs font-bold text-[var(--green)]">
          <Sparkles className="h-4 w-4" />
          Multi-agent pipeline completed
        </div>
      )}
    </div>
  );
}
