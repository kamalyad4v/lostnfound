export function ConfidenceMeter({
  confidence,
  tier,
}: {
  confidence: number | null | undefined;
  tier: string;
}) {
  const pct = confidence !== null && confidence !== undefined ? Math.round(confidence * 100) : null;
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = pct !== null ? circumference * (1 - pct / 100) : circumference;
  const color =
    pct === null
      ? "var(--muted)"
      : pct >= 90
      ? "var(--green)"
      : pct >= 60
      ? "var(--teal)"
      : "var(--amber)";

  return (
    <div className="flex items-center gap-3">
      <div className="relative h-20 w-20 shrink-0">
        <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90">
          <circle
            cx="40"
            cy="40"
            r={radius}
            fill="none"
            stroke="var(--border)"
            strokeWidth="7"
          />
          <circle
            cx="40"
            cy="40"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-700"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-base font-bold text-[var(--fg)]">
            {pct !== null ? `${pct}%` : "Claim"}
          </span>
        </div>
      </div>

      <div>
        <span className="inline-block rounded-full bg-[var(--teal-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[#08555C] dark:text-[#6EE7B7]">
          Tier {tier}
        </span>
        <p className="mt-1 text-xs font-medium text-[var(--muted)]">
          {pct !== null
            ? pct >= 90
              ? "High-confidence match"
              : pct >= 60
              ? "Medium-confidence candidate"
              : "Watch-list signal"
            : "Direct ownership claim"}
        </p>
      </div>
    </div>
  );
}
