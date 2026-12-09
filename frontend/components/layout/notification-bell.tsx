"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Bell, CheckCheck, ExternalLink } from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { NotificationItem } from "@/lib/types";
import { timeAgo } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";

export function NotificationBell() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const { data: notifications = [] } = useQuery<NotificationItem[]>({
    queryKey: ["notifications"],
    queryFn: () => apiFetch<NotificationItem[]>("/notifications"),
    enabled: Boolean(user),
    refetchInterval: 20_000,
  });

  if (!user) return null;

  const unread = notifications.filter((n) => !n.read).length;
  const latest = notifications.slice(0, 8);

  const handleRead = async (id: string) => {
    await apiFetch(`/notifications/${id}/read`, { method: "POST" });
    await qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  const handleReadAll = async () => {
    await apiFetch("/notifications/read-all", { method: "POST" });
    await qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--fg)] hover:bg-[var(--teal-soft)]/50 transition-colors cursor-pointer"
        >
          <span className="sr-only">Notifications ({unread} unread)</span>
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unread > 0 && (
            <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--amber)] px-1 text-[10px] font-bold text-[#14213D]">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="z-50 w-80 sm:w-96 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-2xl"
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border)]">
            <span className="text-sm font-bold text-[var(--fg)]">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void handleReadAll()}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--teal)] hover:underline cursor-pointer"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto py-1 space-y-1">
            {latest.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-[var(--muted)]">
                No notifications yet. Our AI agents will alert you on matches.
              </p>
            ) : (
              latest.map((n) => (
                <DropdownMenu.Item key={n.id} asChild>
                  <Link
                    href={n.link || "/profile?tab=notifications"}
                    onClick={() => {
                      if (!n.read) void handleRead(n.id);
                    }}
                    className={`flex flex-col gap-0.5 rounded-xl px-3 py-2.5 text-left transition-colors outline-none hover:bg-[var(--teal-soft)]/50 ${
                      !n.read ? "bg-[var(--teal-soft)]/30" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--fg)] line-clamp-1">
                        {n.title}
                      </span>
                      <span className="shrink-0 text-[10px] text-[var(--muted)]">
                        {timeAgo(n.created_at)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--muted)] line-clamp-2">{n.body}</p>
                  </Link>
                </DropdownMenu.Item>
              ))
            )}
          </div>

          <div className="border-t border-[var(--border)] pt-1 mt-1">
            <Link
              href="/profile?tab=notifications"
              className="flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-soft)]/40"
            >
              View all notifications <ExternalLink className="h-3 w-3" />
            </Link>
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
