"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import type { CampusData, Item } from "@/lib/types";
import type { FilterState } from "./filter-bar";
import { SilkGalleryCatalog } from "./silk-gallery";

interface ItemsResponse {
  items: Item[];
  total: number;
  page: number;
  page_size: number;
}

export function ItemsListing({ type }: { type: "lost" | "found" }) {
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
    page_size: "24",
  });
  if (filters.q.trim()) queryParams.set("q", filters.q.trim());
  if (filters.category !== "all") queryParams.set("category", filters.category);
  if (filters.location !== "all") queryParams.set("location", filters.location);
  if (filters.status !== "all") queryParams.set("status", filters.status);

  const { data } = useQuery<ItemsResponse>({
    queryKey: ["items", type, page, filters],
    queryFn: () => apiFetch<ItemsResponse>(`/items?${queryParams.toString()}`),
  });

  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 24));

  return (
    <SilkGalleryCatalog
      type={type}
      items={data?.items || []}
      total={data?.total ?? 0}
      page={page}
      totalPages={totalPages}
      filters={filters}
      nodes={campus?.nodes || []}
      onFiltersChange={(next) => {
        setFilters(next);
        setPage(1);
      }}
      onPageChange={setPage}
    />
  );
}
