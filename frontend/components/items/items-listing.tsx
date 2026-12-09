"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { PlusCircle } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { CampusData, Item } from "@/lib/types";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ItemCardSkeleton } from "@/components/ui/skeleton";
import { FilterBar, type FilterState } from "./filter-bar";
import { ItemCard } from "./item-card";

interface ItemsResponse {
  items: Item[];
  total: number;
  page: number;
  page_size: number;
}

export function ItemsListing({ type }: { type: "lost" | "found" }) {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<FilterState>({
    q: "",
    category: "all",
    location: "all",
    status: "all",
  });

  const { data: campus } = useQuery<CampusData>({
    queryKey: ["campus"],
    queryFn: () => apiFetch<CampusData>("/campus"),
    staleTime: 600_000,
  });

  const queryParams = new URLSearchParams({
    type,
    page: String(page),
    page_size: "12",
  });
  if (filters.q.trim()) queryParams.set("q", filters.q.trim());
  if (filters.category !== "all") queryParams.set("category", filters.category);
  if (filters.location !== "all") queryParams.set("location", filters.location);
  if (filters.status !== "all") queryParams.set("status", filters.status);

  const { data, isLoading, isError } = useQuery<ItemsResponse>({
    queryKey: ["items", type, page, filters],
    queryFn: () => apiFetch<ItemsResponse>(`/items?${queryParams.toString()}`),
  });

  const isLost = type === "lost";
  const ctaPath = isLost ? "/lost/new" : "/found/new";
  const ctaHref = user ? ctaPath : `/login?returnTo=${encodeURIComponent(ctaPath)}`;
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 12));

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span
            className={`inline-block rounded-full px-3 py-0.5 text-xs font-bold uppercase tracking-wider ${
              isLost
                ? "bg-[var(--amber-soft)] text-amber-900 dark:text-amber-300"
                : "bg-[var(--teal-soft)] text-[var(--teal)]"
            }`}
          >
            {isLost ? "Lost Section" : "Found Section"}
          </span>
          <h1 className="mt-2 font-display text-3xl font-bold text-[var(--fg)]">
            {isLost ? "Lost Items on Campus" : "Found Items on Campus"}{" "}
            {data ? (
              <span className="text-lg font-medium text-[var(--muted)]">
                ({data.total})
              </span>
            ) : null}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {isLost
              ? "Browse reported lost belongings. Spotted something? Report a found item so AI can match them."
              : "Public listings show generic details only. Distinguishing marks stay hidden for ownership verification."}
          </p>
        </div>

        <Link href={ctaHref}>
          <Button variant={isLost ? "amber" : "primary"} size="lg">
            <PlusCircle className="h-4 w-4" />
            {isLost ? "Add Your Lost Item" : "Report Found Item"}
          </Button>
        </Link>
      </div>

      <FilterBar
        filters={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
        nodes={campus?.nodes || []}
      />

      {isLoading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <ItemCardSkeleton key={i} />
          ))}
        </div>
      ) : isError ? (
        <EmptyState
          title="Could not load items"
          description="Please check that the backend API is running and try refreshing."
        />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          title={`No ${type} items match these filters`}
          description="Try clearing your search or filters, or submit a new report so our AI agents can watch for matches."
          actionLabel={isLost ? "Add Your Lost Item" : "Report Found Item"}
          actionHref={ctaHref}
        />
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {data.items.map((item) => (
              <ItemCard key={item.id} item={item} />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span className="text-xs font-semibold text-[var(--muted)]">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
