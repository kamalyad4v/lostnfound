"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { CampusData } from "@/lib/types";
import { Input } from "@/components/ui/input";

export function LocationPicker({
  node,
  locationText,
  onNodeChange,
  onTextChange,
}: {
  node: string;
  locationText: string;
  onNodeChange: (val: string) => void;
  onTextChange: (val: string) => void;
}) {
  const { data: campus } = useQuery<CampusData>({
    queryKey: ["campus"],
    queryFn: () => apiFetch<CampusData>("/campus"),
    staleTime: 600_000,
  });

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor="loc-node" className="text-xs font-semibold text-[var(--fg)]">
          Campus Location / Building *
        </label>
        <select
          id="loc-node"
          value={node}
          onChange={(e) => onNodeChange(e.target.value)}
          className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--fg)] focus:border-[var(--teal)] focus:outline-none"
        >
          {(campus?.nodes || []).map((n) => (
            <option key={n.id} value={n.id}>
              {n.name} — {n.building}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="loc-exact" className="text-xs font-semibold text-[var(--fg)]">
          Exact spot <span className="text-[var(--muted)]">(optional)</span>
        </label>
        <Input
          id="loc-exact"
          placeholder="e.g. 2nd floor reading table near window"
          value={locationText}
          onChange={(e) => onTextChange(e.target.value)}
        />
      </div>
    </div>
  );
}
