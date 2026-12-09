"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { BRAND, TAGLINE } from "@/lib/constants";
import { BrandLogo } from "./logo";

export function Footer() {
  const pathname = usePathname();
  if (
    pathname === "/" ||
    pathname === "/lost" ||
    pathname === "/found" ||
    pathname.startsWith("/lost/new") ||
    pathname.startsWith("/found/new")
  ) {
    return null;
  }
  return (
    <footer className="border-t border-[var(--border)] bg-[var(--card)] mt-16">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-3">
          <div className="space-y-3">
            <BrandLogo />
            <p className="text-sm text-[var(--muted)] max-w-xs">
              {TAGLINE} Multi-agent AI matching and verified campus handovers.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="space-y-2">
              <p className="font-bold text-[var(--fg)]">Explore</p>
              <ul className="space-y-1.5 text-[var(--muted)]">
                <li>
                  <Link href="/lost" className="hover:text-[var(--teal)]">
                    Lost Section
                  </Link>
                </li>
                <li>
                  <Link href="/found" className="hover:text-[var(--teal)]">
                    Found Section
                  </Link>
                </li>
                <li>
                  <Link href="/lost/new" className="hover:text-[var(--teal)]">
                    Add Your Lost Item
                  </Link>
                </li>
                <li>
                  <Link href="/found/new" className="hover:text-[var(--teal)]">
                    Report Found Item
                  </Link>
                </li>
              </ul>
            </div>
            <div className="space-y-2">
              <p className="font-bold text-[var(--fg)]">Account</p>
              <ul className="space-y-1.5 text-[var(--muted)]">
                <li>
                  <Link href="/profile" className="hover:text-[var(--teal)]">
                    My Profile
                  </Link>
                </li>
                <li>
                  <Link href="/login" className="hover:text-[var(--teal)]">
                    Log in
                  </Link>
                </li>
                <li>
                  <Link href="/signup" className="hover:text-[var(--teal)]">
                    Sign up
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--teal)]">
              <ShieldCheck className="h-4 w-4" />
              Privacy-First Guarantee
            </div>
            <p className="text-xs text-[var(--muted)] leading-relaxed">
              Found item distinguishing details remain hidden from public listings and are used strictly for ownership verification. Sensitive ID photos are automatically shielded.
            </p>
          </div>
        </div>

        <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-[var(--border)] pt-6 text-xs text-[var(--muted)]">
          <p>© {new Date().getFullYear()} {BRAND}. All rights reserved.</p>
          <p className="font-medium text-[var(--fg)]/80">
            Built for PromptWars – NIAT × Aurora University
          </p>
        </div>
      </div>
    </footer>
  );
}
