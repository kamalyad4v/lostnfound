"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { BRAND } from "@/lib/constants";
import type { CampusData, Item } from "@/lib/types";
import type { FilterState } from "./filter-bar";

const SilkGalleryCatalog = dynamic(
  () => import("./silk-gallery").then((m) => m.SilkGalleryCatalog),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-screen bg-[#FAF5EC] text-[#1E1B1A] px-6 py-12">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="flex items-center justify-between border-b border-[#1E1B1A]/15 pb-4">
            <Link href="/" className="font-serif text-xl font-medium">
              {BRAND}
            </Link>
            <div className="flex gap-4 text-sm">
              <Link href="/lost">Lost Section</Link>
              <Link href="/found">Found Section</Link>
            </div>
          </div>
          <p className="text-sm uppercase tracking-widest opacity-70">
            Loading archival catalog...
          </p>
        </div>
      </div>
    ),
  }
);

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
