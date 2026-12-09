"use client";

import Image from "next/image";
import Link from "next/link";
import { Clock, EyeOff, MapPin } from "lucide-react";
import type { Item } from "@/lib/types";
import { buildItemAltText, getCategoryLabel, optimizeCloudinaryUrl, timeAgo } from "@/lib/utils";
import { StatusBadge } from "@/components/ui/status-badge";
import { CategoryIcon } from "./category-icon";

export function ItemCard({ item }: { item: Item }) {
  const href = `/${item.type}/${item.id}`;
  const isPrivacyHidden =
    item.type === "found" && (item.sensitive_photo || !item.photo_public || item.photos.length === 0);
  const photo = item.photos[0];
  const refTime = item.type === "found" ? item.found_at || item.created_at : item.time_to || item.created_at;

  return (
    <Link
      href={href}
      className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-xs transition-all duration-200 hover:-translate-y-1 hover:shadow-lg hover:border-[var(--teal)]/40"
    >
      {/* Image / Illustration */}
      <div className="relative h-44 w-full overflow-hidden bg-[var(--bg)]">
        {photo && !isPrivacyHidden ? (
          <Image
            src={optimizeCloudinaryUrl(photo, 600)}
            alt={buildItemAltText(item)}
            width={600}
            height={360}
            unoptimized={photo.startsWith("data:")}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[var(--teal-soft)]/50 to-[var(--bg)] px-4 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--card)] text-[var(--teal)] shadow-xs">
              <CategoryIcon category={item.category} className="h-6 w-6" />
            </span>
            {item.type === "found" && (item.sensitive_photo || !item.photo_public) && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--card)]/90 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--muted)] border border-[var(--border)]">
                <EyeOff className="h-3 w-3" /> Photo hidden for privacy
              </span>
            )}
          </div>
        )}

        <div className="absolute left-3 top-3">
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider shadow-xs ${
              item.type === "lost"
                ? "bg-[var(--amber)] text-[#14213D]"
                : "bg-[var(--teal)] text-white"
            }`}
          >
            {item.type}
          </span>
        </div>
        <div className="absolute right-3 top-3">
          <StatusBadge status={item.status} />
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--teal)]">
            <CategoryIcon category={item.category} className="h-3.5 w-3.5" />
            <span>{getCategoryLabel(item.category)}</span>
            {item.color && (
              <>
                <span className="text-[var(--muted)]">•</span>
                <span className="capitalize text-[var(--muted)]">{item.color}</span>
              </>
            )}
          </div>
          <h3 className="mt-1 font-display text-lg font-bold text-[var(--fg)] line-clamp-1 group-hover:text-[var(--teal)] transition-colors">
            {item.title}
          </h3>
          <p className="mt-1 text-xs text-[var(--muted)] line-clamp-2">{item.description}</p>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] pt-3 text-xs text-[var(--muted)]">
          <span className="inline-flex items-center gap-1 truncate">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--teal)]" />
            {item.location_node}
          </span>
          <span className="inline-flex items-center gap-1 shrink-0">
            <Clock className="h-3.5 w-3.5" />
            {item.type === "lost" ? "Lost" : "Found"} {timeAgo(refTime)}
          </span>
        </div>
      </div>
    </Link>
  );
}
