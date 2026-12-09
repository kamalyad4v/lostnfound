"use client";

import Link from "next/link";
import { ArrowRight, LogIn, UserPlus } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";

export function HomeAuthSection() {
  const { user, openAuthModal } = useAuth();

  return (
    <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="rounded-3xl border border-[var(--border)] bg-gradient-to-br from-[var(--card)] via-[var(--card)] to-[var(--teal-soft)]/40 p-8 sm:p-10 shadow-sm">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
          <div className="max-w-xl space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-widest text-[var(--teal)]">
              Log in &amp; Sign up
            </span>
            <h2 className="font-display text-3xl font-bold text-[var(--fg)]">
              {user ? `Ready to report, ${user.name.split(" ")[0]}?` : "Join your campus Lost & Found"}
            </h2>
            <p className="text-sm text-[var(--muted)] leading-relaxed">
              {user
                ? "You're signed in. Submit a lost or found report anytime, track live agent matches, or manage your profile."
                : "Create a free campus account in seconds to report lost or found items, receive match alerts, and verify ownership safely."}
            </p>
          </div>

          {user ? (
            <div className="flex flex-wrap gap-3">
              <Link href="/lost/new">
                <Button variant="amber" size="lg">
                  Add Your Lost Item <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="/found/new">
                <Button variant="primary" size="lg">
                  Report Found Item
                </Button>
              </Link>
              <Link href="/profile">
                <Button variant="outline" size="lg">
                  My Profile
                </Button>
              </Link>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="lg" onClick={() => openAuthModal("login")}>
                <LogIn className="h-4 w-4" />
                Log in
              </Button>
              <Button variant="amber" size="lg" onClick={() => openAuthModal("signup")}>
                <UserPlus className="h-4 w-4" />
                Sign up
              </Button>
              <Link
                href="/login"
                className="text-xs font-semibold text-[var(--teal)] hover:underline ml-1"
              >
                Open full login page →
              </Link>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
