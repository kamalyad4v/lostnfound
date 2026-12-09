"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  EyeOff,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api";
import type { Item, ReportDetail } from "@/lib/types";
import { formatDateTime, getCategoryLabel } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { CampusMap } from "./campus-map";
import { CategoryIcon } from "./category-icon";

export function ItemDetailView({ id, expectedType }: { id: string; expectedType: "lost" | "found" }) {
  const router = useRouter();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [claiming, setClaiming] = useState(false);
  const [closing, setClosing] = useState(false);

  const { data: item, isLoading, isError } = useQuery<Item>({
    queryKey: ["item", id],
    queryFn: () => apiFetch<Item>(`/items/${id}`),
  });

  const { data: ownerReport } = useQuery<ReportDetail>({
    queryKey: ["report", id],
    queryFn: () => apiFetch<ReportDetail>(`/reports/${id}`),
    enabled: Boolean(item?.is_owner),
  });

  const handleClaim = async () => {
    if (!user) {
      router.push(`/login?returnTo=${encodeURIComponent(`/${expectedType}/${id}`)}`);
      return;
    }
    setClaiming(true);
    try {
      const res = await apiFetch<{ match_id: string }>(`/matches/${id}/claim`, {
        method: "POST",
      });
      toast.success("Claim started! Answer ownership verification questions.");
      router.push(`/matches/${res.match_id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not start claim.");
    } finally {
      setClaiming(false);
    }
  };

  const handleCloseItem = async () => {
    setClosing(true);
    try {
      await apiFetch(`/items/${id}/close`, { method: "POST" });
      toast.success("Item marked as recovered & closed.");
      await qc.invalidateQueries({ queryKey: ["item", id] });
      await qc.invalidateQueries({ queryKey: ["items"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not close item.");
    } finally {
      setClosing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 space-y-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (isError || !item) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold">Item not found</h1>
        <Link href={`/${expectedType}`}>
          <Button variant="primary">Back to {expectedType} section</Button>
        </Link>
      </div>
    );
  }

  const isPrivacyHidden =
    item.type === "found" && !item.is_owner && (item.sensitive_photo || !item.photo_public || item.photos.length === 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8 space-y-6">
      <Link
        href={`/${item.type}`}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--muted)] hover:text-[var(--teal)]"
      >
        <ArrowLeft className="h-4 w-4" /> Back to {item.type === "lost" ? "Lost" : "Found"} Section
      </Link>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Photos & Campus Map */}
        <div className="lg:col-span-5 space-y-5">
          <Card className="overflow-hidden">
            {item.photos.length > 0 && !isPrivacyHidden ? (
              <div className="space-y-2 p-3">
                <Image
                  src={item.photos[0]}
                  alt={item.title}
                  width={800}
                  height={560}
                  unoptimized
                  className="h-72 w-full rounded-xl object-cover bg-[var(--bg)]"
                />
                {item.photos.length > 1 && (
                  <div className="grid grid-cols-3 gap-2">
                    {item.photos.slice(1).map((p) => (
                      <Image
                        key={p}
                        src={p}
                        alt={item.title}
                        width={260}
                        height={160}
                        unoptimized
                        className="h-20 w-full rounded-lg object-cover border border-[var(--border)]"
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-72 flex-col items-center justify-center gap-3 bg-gradient-to-br from-[var(--teal-soft)]/45 to-[var(--bg)] p-6 text-center">
                <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--card)] text-[var(--teal)] shadow-sm">
                  <CategoryIcon category={item.category} className="h-8 w-8" />
                </span>
                {item.type === "found" && (item.sensitive_photo || !item.photo_public) ? (
                  <div className="space-y-1">
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--fg)]">
                      <EyeOff className="h-4 w-4 text-[var(--teal)]" /> Photo hidden for privacy
                    </p>
                    <p className="text-xs text-[var(--muted)] max-w-xs">
                      Sensitive or restricted photos are protected until ownership is verified.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--muted)]">Category illustration</p>
                )}
              </div>
            )}
          </Card>

          <CampusMap primaryNode={item.location_node} primaryLabel={item.type === "lost" ? "Last seen" : "Found"} />
        </div>

        {/* Right: Details & Actions */}
        <div className="lg:col-span-7 space-y-5">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-3 py-0.5 text-xs font-bold uppercase ${
                      item.type === "lost"
                        ? "bg-[var(--amber-soft)] text-amber-900 dark:text-amber-300"
                        : "bg-[var(--teal-soft)] text-[var(--teal)]"
                    }`}
                  >
                    {item.type}
                  </span>
                  <span className="text-xs font-semibold text-[var(--muted)]">
                    {getCategoryLabel(item.category)}
                  </span>
                </div>
                <StatusBadge status={item.status} />
              </div>

              <h1 className="font-display text-3xl font-bold text-[var(--fg)]">
                {item.title}
              </h1>
            </CardHeader>

            <CardContent className="space-y-5">
              <p className="text-sm leading-relaxed text-[var(--fg)]/90">{item.description}</p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 text-xs">
                <div className="flex items-start gap-2.5">
                  <MapPin className="h-4 w-4 shrink-0 text-[var(--teal)] mt-0.5" />
                  <div>
                    <p className="font-bold text-[var(--fg)]">Campus Location</p>
                    <p className="text-[var(--muted)]">
                      {item.location_node}
                      {item.location_text ? ` — ${item.location_text}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Clock className="h-4 w-4 shrink-0 text-[var(--teal)] mt-0.5" />
                  <div>
                    <p className="font-bold text-[var(--fg)]">
                      {item.type === "lost" ? "Last Seen Window" : "Found Time"}
                    </p>
                    <p className="text-[var(--muted)]">
                      {item.type === "lost"
                        ? `${formatDateTime(item.time_from)} → ${formatDateTime(item.time_to)}`
                        : formatDateTime(item.found_at || item.created_at)}
                    </p>
                  </div>
                </div>
                {item.color && (
                  <div>
                    <p className="font-bold text-[var(--fg)]">Color</p>
                    <p className="capitalize text-[var(--muted)]">{item.color}</p>
                  </div>
                )}
                {item.item_holder && (
                  <div>
                    <p className="font-bold text-[var(--fg)]">Item Holder</p>
                    <p className="capitalize text-[var(--muted)]">{item.item_holder.replace("_", " ")}</p>
                  </div>
                )}
              </div>

              {/* Privacy Note */}
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--teal)]/25 bg-[var(--teal-soft)]/45 p-3.5 text-xs text-[var(--fg)]/85">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--teal)] mt-0.5" />
                <span>
                  No personal phone numbers or emails are exposed. All communication and handovers run through in-app alerts and verified Security Desk OTPs.
                </span>
              </div>

              {/* Action Buttons */}
              {item.type === "found" && !item.is_owner && item.status !== "closed" && (
                <div className="pt-2">
                  <Button
                    variant="amber"
                    size="lg"
                    className="w-full sm:w-auto"
                    disabled={claiming}
                    onClick={() => void handleClaim()}
                  >
                    {claiming ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    This looks like mine
                  </Button>
                </div>
              )}

              {item.is_owner && (
                <div className="flex flex-wrap gap-3 pt-2">
                  <Link href={`/reports/${item.id}`}>
                    <Button variant="primary">View AI Processing Trace</Button>
                  </Link>
                  {item.status !== "closed" && (
                    <Button
                      variant="outline"
                      disabled={closing}
                      onClick={() => void handleCloseItem()}
                    >
                      <CheckCircle2 className="h-4 w-4 text-[var(--green)]" />
                      {closing ? "Updating..." : "Mark as recovered"}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Owner Matches Card */}
          {item.is_owner && ownerReport && ownerReport.matches.length > 0 && (
            <Card>
              <CardHeader>
                <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                  AI-Detected Matches ({ownerReport.matches.length})
                </h2>
              </CardHeader>
              <CardContent className="space-y-3">
                {ownerReport.matches.map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-[var(--teal)] px-2.5 py-0.5 text-xs font-bold text-white">
                          {m.confidence !== null && m.confidence !== undefined
                            ? `${Math.round(m.confidence * 100)}% confidence`
                            : "Manual Claim"}
                        </span>
                        <StatusBadge status={m.state} />
                      </div>
                      <p className="text-xs text-[var(--muted)]">{m.explanation}</p>
                    </div>
                    <Link href={`/matches/${m.id}`}>
                      <Button variant="amber" size="sm">
                        View match &amp; verify
                      </Button>
                    </Link>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
