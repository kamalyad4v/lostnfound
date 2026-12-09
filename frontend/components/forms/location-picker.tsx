"use client";

import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { CampusData } from "@/lib/types";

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
      <div>
        <label htmlFor="loc-node" className="w-label">
          Campus Location / Building *
        </label>
        <select
          id="loc-node"
          value={node}
          onChange={(e) => onNodeChange(e.target.value)}
          className="w-select h-11"
        >
          {(campus?.nodes || []).map((n) => (
            <option key={n.id} value={n.id}>
              {n.name} — {n.building}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="loc-exact" className="w-label">
          Exact spot <span className="text-[var(--ink-60)]">(optional)</span>
        </label>
        <input
          id="loc-exact"
          placeholder="e.g. 2nd floor reading table near window"
          value={locationText}
          onChange={(e) => onTextChange(e.target.value)}
          className="w-input h-11"
        />
      </div>
    </div>
  );
}
