"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import {
  BellRing,
  EyeOff,
  FileSearch,
  KeyRound,
  Layers,
  MapPinned,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const FEATURES = [
  {
    icon: Layers,
    title: "Multi-signal AI matching",
    desc: "Combines visual similarity, semantic text, OCR serials, campus walking distance, timing windows, and hotspot priors.",
    hasBars: true,
  },
  {
    icon: FileSearch,
    title: "Explainable matches",
    desc: "Every candidate match shows the exact per-signal breakdown, radar chart, and a plain-English reason why.",
  },
  {
    icon: EyeOff,
    title: "Privacy-first",
    desc: "Distinguishing marks, contents, and IDs stay hidden from public listings. Sensitive photos are automatically shielded.",
  },
  {
    icon: KeyRound,
    title: "Verified handover",
    desc: "Adaptive ownership questions with decoy traps stop false claimants, followed by Security Desk QR + 6-digit OTP.",
  },
  {
    icon: BellRing,
    title: "Instant alerts",
    desc: "Continuous matching watches future reports and alerts both owner and finder the moment a match crosses threshold.",
  },
  {
    icon: MapPinned,
    title: "Built for campus",
    desc: "Campus-graph aware using real walking distances between blocks, library, canteen, hostels, and the Security Desk.",
  },
];

export function WhyChooseUsSection() {
  return (
    <section className="border-t border-[var(--border)] bg-[var(--card)]/50 py-16 lg:py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl space-y-3">
          <span className="text-xs font-bold uppercase tracking-widest text-[var(--teal)]">
            Why Choose Us
          </span>
          <h2 className="font-display text-3xl font-bold text-[var(--fg)] sm:text-4xl">
            Designed for accuracy, privacy, and trust
          </h2>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, idx) => {
            const Icon = f.icon;
            return (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.3, delay: idx * 0.05 }}
                className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-6 shadow-xs hover:-translate-y-1 transition-transform"
              >
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--teal-soft)] text-[var(--teal)]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold text-[var(--fg)]">
                  {f.title}
                </h3>
                <p className="mt-2 text-sm text-[var(--muted)] leading-relaxed">{f.desc}</p>

                {f.hasBars && (
                  <div className="mt-4 space-y-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                    {[
                      { name: "Visual", pct: 82 },
                      { name: "OCR / ID", pct: 97 },
                      { name: "Campus Geo", pct: 95 },
                    ].map((b) => (
                      <div key={b.name} className="flex items-center gap-2 text-[11px]">
                        <span className="w-16 font-medium text-[var(--muted)]">{b.name}</span>
                        <div className="h-1.5 flex-1 rounded-full bg-[var(--border)]">
                          <div
                            className="h-full rounded-full bg-[var(--teal)]"
                            style={{ width: `${b.pct}%` }}
                          />
                        </div>
                        <span className="w-7 text-right font-bold text-[var(--fg)]">{b.pct}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>

        {/* CTA Band */}
        <div className="mt-12 flex flex-col sm:flex-row items-center justify-between gap-6 rounded-3xl bg-[#14213D] px-7 py-8 text-white shadow-lg">
          <div className="space-y-1 text-center sm:text-left">
            <h3 className="font-display text-2xl font-bold">
              Lost something today? Start in 60 seconds.
            </h3>
            <p className="text-sm text-slate-300">
              Let our multi-agent pipeline scan campus reports and alert you automatically.
            </p>
          </div>
          <Link href="/signup">
            <Button variant="amber" size="lg">
              Sign up free
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
}
