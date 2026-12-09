import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function Stepper({
  steps,
  currentStep,
}: {
  steps: string[];
  currentStep: number;
}) {
  return (
    <nav aria-label="Form progress" className="mb-8">
      <ol className="flex items-center justify-between gap-2">
        {steps.map((label, idx) => {
          const done = idx < currentStep;
          const active = idx === currentStep;
          return (
            <li key={label} className="flex flex-1 items-center gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors",
                    done
                      ? "bg-[var(--green)] text-white"
                      : active
                      ? "bg-[var(--teal)] text-white ring-4 ring-[var(--teal)]/20"
                      : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted)]"
                  )}
                >
                  {done ? <Check className="h-4 w-4" /> : idx + 1}
                </span>
                <span
                  className={cn(
                    "hidden text-xs font-semibold sm:inline",
                    active ? "text-[var(--fg)]" : "text-[var(--muted)]"
                  )}
                >
                  {label}
                </span>
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={cn(
                    "h-0.5 flex-1 rounded-full transition-colors",
                    done ? "bg-[var(--green)]" : "bg-[var(--border)]"
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
