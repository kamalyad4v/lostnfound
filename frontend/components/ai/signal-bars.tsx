import type { SignalEntry } from "@/lib/types";

const SIGNAL_LABELS: Record<string, string> = {
  visual: "Visual",
  text: "Text / Semantic",
  ocr: "OCR / Identifier",
  geo: "Campus Geo",
  temporal: "Timeline",
  prior: "Hotspot Prior",
  registry: "Device Registry",
  evidence: "Access Logs",
};

export function SignalBars({
  signals,
  compact = false,
}: {
  signals: Record<string, SignalEntry>;
  compact?: boolean;
}) {
  const entries = Object.entries(signals).filter(([, v]) =>
    compact ? v.available && v.score !== null : true
  );

  if (entries.length === 0) {
    return (
      <p className="text-xs text-[var(--muted)]">
        No automated signal breakdown for manual claim.
      </p>
    );
  }

  return (
    <div className="space-y-2.5">
      {entries.map(([key, sig]) => {
        const pct = sig.available && sig.score !== null ? Math.round(sig.score * 100) : null;
        return (
          <div key={key} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--fg)]">
                {SIGNAL_LABELS[key] || key}
              </span>
              <span className="font-bold text-[var(--fg)]">
                {pct !== null ? `${pct}%` : "N/A"}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border)]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  pct === null
                    ? "bg-transparent"
                    : pct >= 80
                    ? "bg-[var(--green)]"
                    : pct >= 55
                    ? "bg-[var(--teal)]"
                    : "bg-[var(--amber)]"
                }`}
                style={{ width: `${pct ?? 0}%` }}
              />
            </div>
            {!compact && (
              <p className="text-[11px] text-[var(--muted)]">{sig.reason}</p>
            )}
          </div>
        );
      })}
    </div>
  );
}
