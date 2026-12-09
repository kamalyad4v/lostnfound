"use client";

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
      <div>
        <label htmlFor="found-at" className="w-label">
          When did you find it? *
        </label>
        <input
          id="found-at"
          type="datetime-local"
          value={foundAt}
          onChange={(e) => onFoundAtChange(e.target.value)}
          className="w-input h-11"
        />
      </div>
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <label htmlFor="time-from" className="w-label">
          Last seen from *
        </label>
        <input
          id="time-from"
          type="datetime-local"
          value={timeFrom}
          onChange={(e) => onTimeFromChange(e.target.value)}
          className="w-input h-11"
        />
      </div>
      <div>
        <label htmlFor="time-to" className="w-label">
          Last seen until *
        </label>
        <input
          id="time-to"
          type="datetime-local"
          value={timeTo}
          onChange={(e) => onTimeToChange(e.target.value)}
          className="w-input h-11"
        />
      </div>
    </div>
  );
}
