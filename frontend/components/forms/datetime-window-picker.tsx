"use client";

import { Input } from "@/components/ui/input";

export function DateTimeWindowPicker({
  mode,
  timeFrom,
  timeTo,
  foundAt,
  onTimeFromChange,
  onTimeToChange,
  onFoundAtChange,
}: {
  mode: "lost" | "found";
  timeFrom: string;
  timeTo: string;
  foundAt: string;
  onTimeFromChange: (v: string) => void;
  onTimeToChange: (v: string) => void;
  onFoundAtChange: (v: string) => void;
}) {
  if (mode === "found") {
    return (
      <div className="space-y-1.5">
        <label htmlFor="found-at" className="text-xs font-semibold text-[var(--fg)]">
          When did you find it? *
        </label>
        <Input
          id="found-at"
          type="datetime-local"
          value={foundAt}
          onChange={(e) => onFoundAtChange(e.target.value)}
        />
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor="time-from" className="text-xs font-semibold text-[var(--fg)]">
          Last seen from *
        </label>
        <Input
          id="time-from"
          type="datetime-local"
          value={timeFrom}
          onChange={(e) => onTimeFromChange(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="time-to" className="text-xs font-semibold text-[var(--fg)]">
          Last seen until *
        </label>
        <Input
          id="time-to"
          type="datetime-local"
          value={timeTo}
          onChange={(e) => onTimeToChange(e.target.value)}
        />
      </div>
    </div>
  );
}
