"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowDown,
  Calculator,
  Headphones,
  PlusCircle,
  SearchCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import type { StatsData } from "@/lib/types";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";

function AnimatedCounter({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    let frame = 0;
    const total = 24;
    const timer = setInterval(() => {
      frame += 1;
      const next = (value * frame) / total;
      setDisplay(frame >= total ? value : next);
      if (frame >= total) clearInterval(timer);
    }, 24);
    return () => clearInterval(timer);
  }, [value]);

  return (
    <span>
      {decimals > 0 ? display.toFixed(decimals) : Math.round(display)}
      {suffix}
    </span>
  );
}

const AGENT_CHIPS = ["Intake", "Vision", "Matcher", "Verifier"];

export function HeroSection() {
  const { user } = useAuth();
  const [activeAgent, setActiveAgent] = useState(0);

  const { data: stats } = useQuery<StatsData>({
    queryKey: ["stats"],
    queryFn: () => apiFetch<StatsData>("/stats"),
    refetchInterval: 30_000,
  });

  useEffect(() => {
    const id = setInterval(() => {
      setActiveAgent((prev) => (prev + 1) % AGENT_CHIPS.length);
    }, 1100);
    return () => clearInterval(id);
  }, []);

  const lostHref = user ? "/lost/new" : `/login?returnTo=${encodeURIComponent("/lost/new")}`;
  const foundHref = user ? "/found/new" : `/login?returnTo=${encodeURIComponent("/found/new")}`;

  return (
    <section className="relative overflow-hidden border-b border-[var(--border)] bg-gradient-to-b from-[var(--teal-soft)]/45 via-[var(--bg)] to-[var(--bg)]">
      {/* Subtle geometric accent */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-0 h-96 w-96 rounded-full bg-[var(--amber-soft)]/50 blur-3xl"
      />

      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          {/* Left Copy */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-6 space-y-6"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--teal)]/25 bg-[var(--card)] px-3.5 py-1 text-xs font-semibold text-[var(--teal)] shadow-xs">
                <Sparkles className="h-3.5 w-3.5 text-[var(--amber)]" />
                AI-powered • Multi-agent • Campus-ready
              </span>
              {stats?.mock_mode && (
                <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-medium text-[var(--muted)]">
                  Offline AI Mode
                </span>
              )}
            </div>

            <h1 className="font-display text-4xl font-bold leading-[1.08] text-[var(--fg)] sm:text-5xl lg:text-6xl">
              Lost it. Found it.{" "}
              <span className="text-[var(--teal)]">Reunited.</span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[var(--muted)] sm:text-lg">
              Our team of AI agents compares photos, descriptions, locations and timing to match lost and found items in seconds, then verifies ownership before anything is handed over.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href={lostHref}>
                <Button variant="amber" size="lg">
                  <PlusCircle className="h-4 w-4" />
                  Report a lost item
                </Button>
              </Link>
              <Link href={foundHref}>
                <Button variant="primary" size="lg">
                  <SearchCheck className="h-4 w-4" />
                  I found something
                </Button>
              </Link>
              <a
                href="#about"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-[var(--fg)]/80 hover:text-[var(--teal)]"
              >
                See how it works <ArrowDown className="h-4 w-4" />
              </a>
            </div>
          </motion.div>

          {/* Right Animated AI Composition */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="lg:col-span-6"
          >
            <div className="relative rounded-3xl border border-[var(--border)] bg-[var(--card)]/90 p-5 sm:p-6 shadow-xl backdrop-blur-sm">
              {/* Animated scanning beam */}
              <motion.div
                aria-hidden="true"
                animate={{ y: [0, 210, 0] }}
                transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
                className="pointer-events-none absolute inset-x-4 top-5 z-10 h-0.5 bg-gradient-to-r from-transparent via-[var(--teal)] to-transparent opacity-80 shadow-[0_0_12px_var(--teal)]"
              />

              {/* Top Match Ring Badge */}
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Live Multi-Signal Scan
                </span>
                <motion.div
                  animate={{ scale: [1, 1.05, 1] }}
                  transition={{ duration: 2.2, repeat: Infinity }}
                  className="inline-flex items-center gap-2 rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-3 py-1 text-xs font-bold text-[var(--green)]"
                >
                  <span className="h-2 w-2 rounded-full bg-[var(--green)] animate-ping" />
                  92% Match Confidence
                </motion.div>
              </div>

              {/* 3 Floating Item Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  {
                    icon: Wallet,
                    title: "Black Fastrack Wallet",
                    meta: "Library 2F • 18m ago",
                    accent: "bg-[var(--amber-soft)] text-amber-800 dark:text-amber-300",
                    match: "92%",
                  },
                  {
                    icon: Headphones,
                    title: "White boAt Case",
                    meta: "Canteen • Blue sticker",
                    accent: "bg-[var(--teal-soft)] text-[var(--teal)]",
                    match: "87%",
                  },
                  {
                    icon: Calculator,
                    title: "Casio fx-991EX",
                    meta: "Block C • Engraved",
                    accent: "bg-emerald-100 dark:bg-emerald-950/50 text-[var(--green)]",
                    match: "99%",
                  },
                ].map((card, i) => {
                  const Icon = card.icon;
                  return (
                    <motion.div
                      key={card.title}
                      animate={{ y: [0, i % 2 === 0 ? -5 : 5, 0] }}
                      transition={{ duration: 3.5 + i * 0.4, repeat: Infinity, ease: "easeInOut" }}
                      className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${card.accent}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="text-[11px] font-bold text-[var(--teal)]">{card.match}</span>
                      </div>
                      <p className="text-xs font-bold text-[var(--fg)] leading-snug">{card.title}</p>
                      <p className="text-[11px] text-[var(--muted)]">{card.meta}</p>
                    </motion.div>
                  );
                })}
              </div>

              {/* Sequential Agent Chips */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5">
                <span className="text-[11px] font-semibold text-[var(--muted)]">Active Agents:</span>
                <div className="flex flex-wrap gap-1.5">
                  {AGENT_CHIPS.map((chip, idx) => {
                    const isLit = idx === activeAgent;
                    return (
                      <span
                        key={chip}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold transition-all duration-300 ${
                          isLit
                            ? "bg-[var(--teal)] text-white shadow-sm scale-105"
                            : "bg-[var(--card)] text-[var(--muted)] border border-[var(--border)]"
                        }`}
                      >
                        {chip}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Live Stats Strip */}
        <div className="mt-12 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            { label: "Items Reported", val: stats?.reported ?? 12, suffix: "" },
            { label: "Matches Detected", val: stats?.matched ?? 4, suffix: "" },
            { label: "Items Reunited", val: stats?.recovered ?? 0, suffix: "" },
            {
              label: "Avg. Time to Match",
              val: stats?.avg_minutes_to_match ?? 1.4,
              decimals: 1,
              suffix: " min",
            },
          ].map((st) => (
            <div
              key={st.label}
              className="rounded-2xl border border-[var(--border)] bg-[var(--card)] px-5 py-4 shadow-xs"
            >
              <p className="font-display text-2xl sm:text-3xl font-bold text-[var(--fg)]">
                <AnimatedCounter
                  value={st.val}
                  decimals={st.decimals || 0}
                  suffix={st.suffix}
                />
              </p>
              <p className="mt-0.5 text-xs font-medium text-[var(--muted)]">{st.label}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
