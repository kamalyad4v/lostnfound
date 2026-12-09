"use client";

import { HelpCircle } from "lucide-react";
import type { VerificationQuestion } from "@/lib/types";
import { Input } from "@/components/ui/input";

export function QuestionCard({
  index,
  question,
  value,
  onChange,
  disabled = false,
}: {
  index: number;
  question: VerificationQuestion;
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--teal)] text-xs font-bold text-white">
          {index + 1}
        </span>
        <div className="space-y-1 flex-1">
          <p className="text-sm font-semibold text-[var(--fg)]">{question.question}</p>
          <p className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
            <HelpCircle className="h-3 w-3" /> Answer honestly; if your item does not have a detail asked about, say &quot;No&quot;.
          </p>
        </div>
      </div>
      <Input
        aria-label={`Answer for question ${index + 1}`}
        placeholder="Type your answer..."
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
