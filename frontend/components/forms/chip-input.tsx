"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";

export function ChipInput({
  label,
  placeholder,
  values,
  onChange,
}: {
  label: string;
  placeholder: string;
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const addChip = () => {
    const clean = draft.trim().replace(/,$/, "");
    if (!clean) return;
    if (!values.includes(clean)) {
      onChange([...values, clean]);
    }
    setDraft("");
  };

  return (
    <div className="space-y-2">
      <label className="w-label">{label}</label>
      <div className="flex gap-2">
        <input
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addChip();
            }
          }}
          className="w-input"
        />
        <button
          type="button"
          onClick={addChip}
          aria-label={`Add ${label}`}
          className="w-btn-outline shrink-0 rounded-lg"
        >
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>
      {values.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {values.map((chip) => (
            <span
              key={chip}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#1E1B1A] bg-[#E8DCC4] px-3 py-1 text-[11px] font-medium text-[#1E1B1A]"
              style={{ fontFamily: "var(--font-mono-silk)" }}
            >
              {chip}
              <button
                type="button"
                aria-label={`Remove ${chip}`}
                onClick={() => onChange(values.filter((v) => v !== chip))}
                className="hover:opacity-60 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
