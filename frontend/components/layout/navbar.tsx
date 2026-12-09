"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ChevronDown,
  LogOut,
  Menu,
  PackageCheck,
  Settings,
  ShieldCheck,
  User as UserIcon,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BrandLogo } from "./logo";
import { NotificationBell } from "./notification-bell";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (
    pathname === "/" ||
    pathname === "/lost" ||
    pathname === "/found" ||
    pathname.startsWith("/lost/new") ||
    pathname.startsWith("/found/new")
  ) {
    return null;
  }

  const navItems = [
    { label: "Lost Section", href: "/lost", protected: false },
    { label: "Found Section", href: "/found", protected: false },
    { label: "Add Your Lost Item", href: "/lost/new", protected: true },
    { label: "Report Found Item", href: "/found/new", protected: true },
  ];

  const resolveHref = (item: { href: string; protected: boolean }) => {
    if (item.protected && !user) {
      return `/login?returnTo=${encodeURIComponent(item.href)}`;
    }
    return item.href;
  };

  const handleLogout = async () => {
    setMobileOpen(false);
    await logout();
    router.replace("/");
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--card)]/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <BrandLogo />

        {/* Center Navigation Links (Desktop) */}
        <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-1">
          {navItems.map((item) => {
            const active =
              pathname === item.href ||
              (item.href !== "/" && item.href !== "/lost" && item.href !== "/found"
                ? pathname.startsWith(item.href)
                : pathname === item.href);
            return (
              <Link
                key={item.href}
                href={resolveHref(item)}
                className={cn(
                  "rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors",
                  active
                    ? "bg-[var(--teal-soft)] text-[var(--teal)]"
                    : "text-[var(--fg)]/80 hover:bg-[var(--border)]/50 hover:text-[var(--fg)]"
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right Cluster */}
        <div className="hidden lg:flex items-center gap-2.5">
          <ThemeToggle />

          {user ? (
            <>
              <NotificationBell />
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    aria-label="My Profile menu"
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-2.5 py-1.5 text-sm font-semibold text-[var(--fg)] hover:bg-[var(--teal-soft)]/40 transition-colors cursor-pointer"
                  >
                    {user.avatar_url ? (
                      <Image
                        src={user.avatar_url}
                        alt={user.name}
                        width={24}
                        height={24}
                        unoptimized
                        className="h-6 w-6 rounded-full object-cover"
                      />
                    ) : (
                      <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--teal)] text-white">
                        <UserIcon className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <span className="max-w-[110px] truncate">My Profile</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={8}
                    className="z-50 w-56 rounded-2xl border border-[var(--border)] bg-[var(--card)] p-1.5 shadow-xl"
                  >
                    <div className="px-3 py-2 border-b border-[var(--border)] mb-1">
                      <p className="text-xs font-bold text-[var(--fg)] truncate">{user.name}</p>
                      <p className="text-[11px] text-[var(--muted)] truncate">{user.email}</p>
                    </div>
                    <DropdownMenu.Item asChild>
                      <Link
                        href="/profile?tab=info"
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[var(--fg)] outline-none hover:bg-[var(--teal-soft)]/50"
                      >
                        <UserIcon className="h-4 w-4 text-[var(--teal)]" />
                        Edit my info
                      </Link>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item asChild>
                      <Link
                        href="/profile?tab=items"
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[var(--fg)] outline-none hover:bg-[var(--teal-soft)]/50"
                      >
                        <PackageCheck className="h-4 w-4 text-[var(--teal)]" />
                        My Items
                      </Link>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item asChild>
                      <Link
                        href="/profile?tab=settings"
                        className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[var(--fg)] outline-none hover:bg-[var(--teal-soft)]/50"
                      >
                        <Settings className="h-4 w-4 text-[var(--teal)]" />
                        Settings
                      </Link>
                    </DropdownMenu.Item>
                    {user.role === "admin" && (
                      <DropdownMenu.Item asChild>
                        <Link
                          href="/admin"
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-semibold text-[var(--amber)] outline-none hover:bg-[var(--amber-soft)]/40"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          Security Desk
                        </Link>
                      </DropdownMenu.Item>
                    )}
                    <div className="my-1 border-t border-[var(--border)]" />
                    <DropdownMenu.Item
                      onSelect={() => void handleLogout()}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[var(--red)] outline-none hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      Log out
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link href="/login">
                <Button variant="ghost" size="sm">
                  Log in
                </Button>
              </Link>
              <Link href="/signup">
                <Button variant="amber" size="sm">
                  Sign up
                </Button>
              </Link>
            </div>
          )}
        </div>

        {/* Mobile Controls */}
        <div className="flex items-center gap-2 lg:hidden">
          <ThemeToggle />
          {user && <NotificationBell />}
          <button
            type="button"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--fg)]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-[var(--border)] bg-[var(--card)] px-4 py-4 lg:hidden space-y-2">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={resolveHref(item)}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "block rounded-xl px-3.5 py-2.5 text-sm font-semibold",
                pathname === item.href
                  ? "bg-[var(--teal-soft)] text-[var(--teal)]"
                  : "text-[var(--fg)] hover:bg-[var(--border)]/40"
              )}
            >
              {item.label}
            </Link>
          ))}
          <div className="border-t border-[var(--border)] pt-3 mt-2 space-y-2">
            {user ? (
              <>
                <Link
                  href="/profile?tab=info"
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-xl px-3.5 py-2 text-sm font-semibold hover:bg-[var(--border)]/40"
                >
                  My Profile – Edit my info
                </Link>
                <Link
                  href="/profile?tab=settings"
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-xl px-3.5 py-2 text-sm font-semibold hover:bg-[var(--border)]/40"
                >
                  Settings
                </Link>
                <Link
                  href="/profile?tab=items"
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-xl px-3.5 py-2 text-sm font-semibold hover:bg-[var(--border)]/40"
                >
                  My Items
                </Link>
                {user.role === "admin" && (
                  <Link
                    href="/admin"
                    onClick={() => setMobileOpen(false)}
                    className="block rounded-xl px-3.5 py-2 text-sm font-semibold text-[var(--amber)]"
                  >
                    Security Desk
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="w-full text-left rounded-xl px-3.5 py-2 text-sm font-semibold text-[var(--red)]"
                >
                  Log out
                </button>
              </>
            ) : (
              <div className="flex gap-2">
                <Link href="/login" className="flex-1" onClick={() => setMobileOpen(false)}>
                  <Button variant="outline" className="w-full">
                    Log in
                  </Button>
                </Link>
                <Link href="/signup" className="flex-1" onClick={() => setMobileOpen(false)}>
                  <Button variant="amber" className="w-full">
                    Sign up
                  </Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
