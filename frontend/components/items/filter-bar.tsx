"use client";

import { Search } from "lucide-react";
import { CATEGORIES } from "@/lib/constants";
import type { CampusNode } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface FilterState {
  q: string;
  category: string;
  location: string;
  status: string;
}

export function FilterBar({
  filters,
  onChange,
  nodes,
}: {
  filters: FilterState;
  onChange: (next: FilterState) => void;
  nodes: CampusNode[];
}) {
  const quickCats = ["all", "wallet", "earphones", "calculator", "bag", "keys", "charger", "bottle", "id_card", "phone"];

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-xs space-y-4">
      <div className="grid gap-3 md:grid-cols-12">
        <div className="relative md:col-span-6">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          <Input
            aria-label="Search items"
            placeholder="Search by item, color, or location..."
            className="pl-10"
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
          />
        </div>

        <div className="md:col-span-3">
          <select
            aria-label="Filter by campus location"
            value={filters.location}
            onChange={(e) => onChange({ ...filters, location: e.target.value })}
            className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--fg)] focus:border-[var(--teal)] focus:outline-none"
          >
            <option value="all">All Campus Locations</option>
            {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name} ({n.id})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <select
            aria-label="Filter by status"
            value={filters.status}
            onChange={(e) => onChange({ ...filters, status: e.target.value })}
            className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm text-[var(--fg)] focus:border-[var(--teal)] focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="matched">Matched</option>
            <option value="handover">Handover</option>
            <option value="closed">Closed / Reunited</option>
          </select>
        </div>
      </div>

      {/* Category Chips */}
      <div className="flex flex-wrap gap-1.5">
        {quickCats.map((catId) => {
          const active = filters.category === catId;
          const label =
            catId === "all"
              ? "All Categories"
              : CATEGORIES.find((c) => c.id === catId)?.label || catId;
          return (
            <button
              key={catId}
              type="button"
              onClick={() => onChange({ ...filters, category: catId })}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer",
                active
                  ? "bg-[var(--teal)] text-white"
                  : "border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
