import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function Stepper({
  steps,
  currentStep,
  variant = "default",
}: {
  steps: string[];
  currentStep: number;
  variant?: "default" | "silk";
}) {
  const isSilk = variant === "silk";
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
                    isSilk
                      ? done
                        ? "bg-[#5B3BD1] text-white"
                        : active
                        ? "bg-[#1E1B1A] text-white ring-4 ring-[#E8DCC4]"
                        : "border border-[rgba(30,27,26,0.3)] bg-[#FAF5EC] text-[rgba(30,27,26,0.6)]"
                      : done
                      ? "bg-[var(--green)] text-white"
                      : active
                      ? "bg-[var(--teal)] text-white ring-4 ring-[var(--teal)]/20"
                      : "border border-[var(--border)] bg-[var(--card)] text-[var(--muted)]"
                  )}
                >
                  {done ? <Check className="h-4 w-4" /> : `0${idx + 1}`}
                </span>
                <span
                  className={cn(
                    "hidden text-xs sm:inline",
                    isSilk
                      ? cn(
                          "uppercase tracking-wider",
                          active ? "font-semibold text-[#1E1B1A]" : "text-[rgba(30,27,26,0.55)]"
                        )
                      : cn(
                          "font-semibold",
                          active ? "text-[var(--fg)]" : "text-[var(--muted)]"
                        )
                  )}
                  style={isSilk ? { fontFamily: "var(--font-mono-silk)" } : undefined}
                >
                  {label}
                </span>
              </div>
              {idx < steps.length - 1 && (
                <div
                  className={cn(
                    "h-[1px] flex-1 transition-colors",
                    isSilk
                      ? done
                        ? "bg-[#5B3BD1]"
                        : "bg-[rgba(30,27,26,0.2)]"
                      : done
                      ? "h-0.5 rounded-full bg-[var(--green)]"
                      : "h-0.5 rounded-full bg-[var(--border)]"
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
