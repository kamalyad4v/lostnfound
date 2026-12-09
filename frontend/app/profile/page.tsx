"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import {
  Bell,
  CheckCheck,
  KeyRound,
  Loader2,
  Package,
  Settings,
  Trash2,
  Upload,
  User as UserIcon,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api";
import type { Item, NotificationItem, User } from "@/lib/types";
import { timeAgo } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { AuthGuard } from "@/components/layout/auth-guard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input, Textarea } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";

type ProfileTab = "info" | "settings" | "items" | "notifications";

function ProfileContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const qc = useQueryClient();
  const { user, setUser, logout } = useAuth();
  const { theme, setTheme } = useTheme();

  const urlTab = searchParams.get("tab") as ProfileTab | null;
  const tab: ProfileTab =
    urlTab && ["info", "settings", "items", "notifications"].includes(urlTab) ? urlTab : "info";

  // Draft overrides layered over live `user` values (avoids setState in useEffect)
  const [draft, setDraft] = useState<{
    name?: string;
    regNo?: string;
    department?: string;
    phone?: string;
    bio?: string;
    notifInapp?: boolean;
    notifEmail?: boolean;
  }>({});
  const name = draft.name ?? user?.name ?? "";
  const regNo = draft.regNo ?? user?.reg_no ?? "";
  const department = draft.department ?? user?.department ?? "";
  const phone = draft.phone ?? user?.phone ?? "";
  const bio = draft.bio ?? user?.bio ?? "";
  const notifInapp = draft.notifInapp ?? user?.notif_inapp ?? true;
  const notifEmail = draft.notifEmail ?? user?.notif_email ?? true;

  const [savingInfo, setSavingInfo] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // Settings state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // My Items filter
  const [itemsSubTab, setItemsSubTab] = useState<"lost" | "found">("lost");

  const { data: myItems = [] } = useQuery<Item[]>({
    queryKey: ["my-items"],
    queryFn: () => apiFetch<Item[]>("/items/mine"),
    enabled: Boolean(user),
  });

  const { data: notifications = [] } = useQuery<NotificationItem[]>({
    queryKey: ["notifications"],
    queryFn: () => apiFetch<NotificationItem[]>("/notifications"),
    enabled: Boolean(user),
  });

  const switchTab = (next: ProfileTab) => {
    router.replace(`/profile?tab=${next}`);
  };

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInfo(true);
    try {
      const updated = await apiFetch<User>("/users/me", {
        method: "PATCH",
        body: JSON.stringify({
          name,
          reg_no: regNo || null,
          department: department || null,
          phone: phone || null,
          bio: bio || null,
        }),
      });
      setUser(updated);
      toast.success("Profile updated.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save profile.");
    } finally {
      setSavingInfo(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const updated = await apiFetch<User>("/users/me/avatar", {
        method: "POST",
        body: form,
      });
      setUser(updated);
      toast.success("Avatar updated.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not upload avatar.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveNotifPrefs = async (inapp: boolean, email: boolean) => {
    setDraft((prev) => ({ ...prev, notifInapp: inapp, notifEmail: email }));
    try {
      const updated = await apiFetch<User>("/users/me", {
        method: "PATCH",
        body: JSON.stringify({ notif_inapp: inapp, notif_email: email }),
      });
      setUser(updated);
      toast.success("Notification preferences saved.");
    } catch {
      toast.error("Failed to save preferences.");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      await apiFetch("/users/me/password", {
        method: "POST",
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      toast.success("Password updated.");
      setCurrentPassword("");
      setNewPassword("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not update password.");
    } finally {
      setSavingPw(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await apiFetch("/users/me", { method: "DELETE" });
      await logout();
      toast.success("Account deleted and reports anonymized.");
      router.push("/");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not delete account.");
      setDeleting(false);
    }
  };

  const filteredItems = myItems.filter((it) => it.type === itemsSubTab);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[var(--fg)]">My Profile</h1>
          <p className="text-sm text-[var(--muted)]">
            Manage your campus identity, notification settings, and reported items.
          </p>
        </div>
      </div>

      {/* Tabs Bar */}
      <div role="tablist" aria-label="Profile sections" className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3">
        {[
          { id: "info", label: "Edit my info", icon: UserIcon },
          { id: "settings", label: "Settings", icon: Settings },
          { id: "items", label: `My Items (${myItems.length})`, icon: Package },
          { id: "notifications", label: `Notifications (${notifications.filter((n) => !n.read).length})`, icon: Bell },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(t.id as ProfileTab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                active
                  ? "bg-[var(--teal)] text-white"
                  : "border border-[var(--border)] bg-[var(--card)] text-[var(--fg)] hover:bg-[var(--teal-soft)]/50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB: EDIT MY INFO */}
      {tab === "info" && user && (
        <Card>
          <CardHeader>
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">Edit my info</h2>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center gap-4">
              {user.avatar_url ? (
                <Image
                  src={user.avatar_url}
                  alt={user.name}
                  width={64}
                  height={64}
                  unoptimized
                  className="h-16 w-16 rounded-2xl object-cover border border-[var(--border)]"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--teal)] text-xl font-bold text-white">
                  {user.name.charAt(0).toUpperCase()}
                </div>
              )}
              <div>
                <label className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-xs font-semibold text-[var(--fg)] hover:border-[var(--teal)] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingAvatar ? "Uploading..." : "Upload Avatar"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => void handleAvatarUpload(e)}
                  />
                </label>
                <p className="mt-1 text-[11px] text-[var(--muted)]">
                  JPG, PNG, or WebP up to 5 MB.
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveInfo(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="profile-name" className="text-xs font-semibold text-[var(--fg)]">Full Name</label>
                  <Input id="profile-name" value={name} onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))} required />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="profile-email" className="text-xs font-semibold text-[var(--fg)]">
                    Email <span className="text-[var(--muted)]">(read-only)</span>
                  </label>
                  <Input id="profile-email" value={user.email} disabled />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="profile-reg" className="text-xs font-semibold text-[var(--fg)]">Registration / Roll No.</label>
                  <Input id="profile-reg" value={regNo} onChange={(e) => setDraft((p) => ({ ...p, regNo: e.target.value }))} placeholder="252U1R1042" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="profile-dept" className="text-xs font-semibold text-[var(--fg)]">Department</label>
                  <Input id="profile-dept" value={department} onChange={(e) => setDraft((p) => ({ ...p, department: e.target.value }))} placeholder="Computer Science" />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="profile-phone" className="text-xs font-semibold text-[var(--fg)]">
                    Phone <span className="text-[var(--muted)]">(optional, kept strictly private)</span>
                  </label>
                  <Input id="profile-phone" value={phone} onChange={(e) => setDraft((p) => ({ ...p, phone: e.target.value }))} placeholder="+91 ..." />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <label htmlFor="profile-bio" className="text-xs font-semibold text-[var(--fg)]">Bio</label>
                  <Textarea id="profile-bio" value={bio} onChange={(e) => setDraft((p) => ({ ...p, bio: e.target.value }))} placeholder="A short note about your campus role..." />
                </div>
              </div>
              <Button type="submit" variant="primary" disabled={savingInfo}>
                {savingInfo && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Changes
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* TAB: SETTINGS */}
      {tab === "settings" && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                Notifications &amp; Appearance
              </h2>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-3">
                <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-sm cursor-pointer">
                  <span>In-app match &amp; handover notifications</span>
                  <input
                    type="checkbox"
                    checked={notifInapp}
                    onChange={(e) => void handleSaveNotifPrefs(e.target.checked, notifEmail)}
                    className="h-4 w-4 accent-[var(--teal)]"
                  />
                </label>
                <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-sm cursor-pointer">
                  <span>Email outbox alerts (writes to demo outbox)</span>
                  <input
                    type="checkbox"
                    checked={notifEmail}
                    onChange={(e) => void handleSaveNotifPrefs(notifInapp, e.target.checked)}
                    className="h-4 w-4 accent-[var(--teal)]"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--fg)]">Theme</p>
                <div className="flex gap-2">
                  {["light", "dark", "system"].map((mode) => (
                    <Button
                      key={mode}
                      type="button"
                      variant={theme === mode ? "primary" : "outline"}
                      size="sm"
                      className="capitalize"
                      onClick={() => setTheme(mode)}
                    >
                      {mode}
                    </Button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                Change Password
              </h2>
            </CardHeader>
            <CardContent>
              <form onSubmit={(e) => void handleChangePassword(e)} className="grid gap-4 sm:grid-cols-2">
                <Input
                  type="password"
                  placeholder="Current password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
                <Input
                  type="password"
                  placeholder="New password (min 8 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                />
                <div className="sm:col-span-2">
                  <Button type="submit" variant="outline" disabled={savingPw}>
                    <KeyRound className="h-4 w-4" />
                    {savingPw ? "Updating..." : "Update Password"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="border-[var(--red)]/30">
            <CardHeader>
              <h2 className="font-display text-xl font-bold text-[var(--red)]">
                Delete my account
              </h2>
            </CardHeader>
            <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-xs text-[var(--muted)] max-w-lg">
                Permanently removes your personal info and anonymizes your lost/found reports in compliance with campus privacy rules.
              </p>
              <Button variant="danger" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="h-4 w-4" /> Delete my account
              </Button>
            </CardContent>
          </Card>

          <ConfirmDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            title="Delete your account?"
            description="Your personal profile, email, and phone will be erased and your reports anonymized. This action cannot be undone."
            confirmLabel="Yes, delete my account"
            danger
            loading={deleting}
            onConfirm={handleDeleteAccount}
          />
        </div>
      )}

      {/* TAB: MY ITEMS */}
      {tab === "items" && (
        <div className="space-y-4">
          <div className="flex gap-2">
            {(["lost", "found"] as const).map((t) => (
              <Button
                key={t}
                variant={itemsSubTab === t ? "primary" : "outline"}
                size="sm"
                onClick={() => setItemsSubTab(t)}
              >
                {t === "lost" ? "Lost Reports" : "Found Reports"} (
                {myItems.filter((it) => it.type === t).length})
              </Button>
            ))}
          </div>

          {filteredItems.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center space-y-3">
                <p className="text-sm text-[var(--muted)]">
                  You haven&apos;t reported any {itemsSubTab} items yet.
                </p>
                <Link href={`/${itemsSubTab}/new`}>
                  <Button variant="amber">
                    {itemsSubTab === "lost" ? "Add Your Lost Item" : "Report Found Item"}
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredItems.map((it) => (
                <Card key={it.id}>
                  <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-lg font-bold text-[var(--fg)]">
                          {it.title}
                        </span>
                        <StatusBadge status={it.status} />
                        {it.best_match_confidence !== null &&
                          it.best_match_confidence !== undefined && (
                            <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/50 px-2.5 py-0.5 text-xs font-bold text-[var(--green)]">
                              Best match: {Math.round(it.best_match_confidence * 100)}%
                            </span>
                          )}
                      </div>
                      <p className="text-xs text-[var(--muted)]">
                        {it.location_node} • Updated {timeAgo(it.updated_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Link href={`/${it.type}/${it.id}`}>
                        <Button variant="outline" size="sm">
                          View Listing
                        </Button>
                      </Link>
                      <Link href={`/reports/${it.id}`}>
                        <Button variant="primary" size="sm">
                          AI Matches &amp; Trace
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: NOTIFICATIONS */}
      {tab === "notifications" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[var(--fg)]">
              All Notifications
            </h2>
            {notifications.some((n) => !n.read) && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  await apiFetch("/notifications/read-all", { method: "POST" });
                  await qc.invalidateQueries({ queryKey: ["notifications"] });
                  toast.success("All notifications marked as read.");
                }}
              >
                <CheckCheck className="h-4 w-4" /> Mark all read
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-2.5">
            {notifications.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--muted)]">
                No notifications yet.
              </p>
            ) : (
              notifications.map((n) => (
                <Link
                  key={n.id}
                  href={n.link || "/profile?tab=items"}
                  onClick={async () => {
                    if (!n.read) {
                      await apiFetch(`/notifications/${n.id}/read`, { method: "POST" });
                      await qc.invalidateQueries({ queryKey: ["notifications"] });
                    }
                  }}
                  className={`block rounded-2xl border p-4 transition-colors ${
                    n.read
                      ? "border-[var(--border)] bg-[var(--bg)]"
                      : "border-[var(--teal)]/40 bg-[var(--teal-soft)]/35"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[var(--fg)]">{n.title}</p>
                    <span className="text-xs text-[var(--muted)]">{timeAgo(n.created_at)}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted)]">{n.body}</p>
                </Link>
              ))
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <AuthGuard>
      <Suspense fallback={<div className="mx-auto max-w-5xl px-4 py-10">Loading profile...</div>}>
        <ProfileContent />
      </Suspense>
    </AuthGuard>
  );
}
