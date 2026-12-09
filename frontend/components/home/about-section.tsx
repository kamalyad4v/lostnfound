"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Cpu, FilePlus2, Handshake, ShieldCheck } from "lucide-react";
import { AGENT_PIPELINE_INFO } from "@/lib/constants";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    step: "01",
    title: "Report in 60s",
    desc: "Share what you lost or found, add optional photos, and mark private details only you know.",
    icon: FilePlus2,
  },
  {
    step: "02",
    title: "AI Analyzes in Parallel",
    desc: "Intake and Vision agents extract structured signals, OCR text, campus distance, and time gaps simultaneously.",
    icon: Cpu,
  },
  {
    step: "03",
    title: "Verify Ownership",
    desc: "Claimants answer hidden-detail questions (plus a decoy trap) before any item or identity is revealed.",
    icon: ShieldCheck,
  },
  {
    step: "04",
    title: "Safe Handover",
    desc: "Pick a Security Desk time slot and complete recovery with a verified QR token and 6-digit OTP.",
    icon: Handshake,
  },
];

export function AboutSection() {
  const [selectedAgent, setSelectedAgent] = useState(AGENT_PIPELINE_INFO[0]);

  return (
    <section id="about" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
      <div className="max-w-3xl space-y-3">
        <span className="text-xs font-bold uppercase tracking-widest text-[var(--teal)]">
          About Us
        </span>
        <h2 className="font-display text-3xl font-bold text-[var(--fg)] sm:text-4xl">
          Built to bring things back
        </h2>
        <p className="text-base text-[var(--muted)] leading-relaxed">
          Campus lost property is chaotic—scattered across noisy WhatsApp groups, dusty notice boards, and overcrowded security desks. Reunite AI replaces guesswork with an autonomous multi-agent workflow that protects privacy and reunites owners fast.
        </p>
      </div>

      {/* 4-Step Animated Timeline */}
      <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((s, idx) => {
          const Icon = s.icon;
          return (
            <motion.div
              key={s.step}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.35, delay: idx * 0.08 }}
              className="group rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 shadow-xs hover:-translate-y-1 hover:border-[var(--teal)]/40 transition-all"
            >
              <div className="flex items-center justify-between mb-4">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--teal-soft)] text-[var(--teal)]">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="font-display text-2xl font-bold text-[var(--border)] group-hover:text-[var(--amber)] transition-colors">
                  {s.step}
                </span>
              </div>
              <h3 className="font-display text-lg font-bold text-[var(--fg)]">{s.title}</h3>
              <p className="mt-1.5 text-sm text-[var(--muted)] leading-relaxed">{s.desc}</p>
            </motion.div>
          );
        })}
      </div>

      {/* Interactive 6-Agent Pipeline Diagram */}
      <div className="mt-12 rounded-3xl border border-[var(--border)] bg-[var(--card)] p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
          <div>
            <h3 className="font-display text-xl font-bold text-[var(--fg)]">
              Interactive Multi-Agent Pipeline
            </h3>
            <p className="text-xs text-[var(--muted)]">
              Hover or tap any agent below to inspect how it collaborates in real time.
            </p>
          </div>
          <span className="inline-flex items-center rounded-full bg-[var(--amber-soft)] px-3 py-1 text-xs font-bold text-amber-900 dark:text-amber-300">
            LLMs reason • Code calculates
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {AGENT_PIPELINE_INFO.map((ag, idx) => {
            const active = selectedAgent.id === ag.id;
            return (
              <button
                key={ag.id}
                type="button"
                onMouseEnter={() => setSelectedAgent(ag)}
                onClick={() => setSelectedAgent(ag)}
                className={cn(
                  "flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all cursor-pointer",
                  active
                    ? "border-[var(--teal)] bg-[var(--teal-soft)]/70 shadow-sm"
                    : "border-[var(--border)] bg-[var(--bg)] hover:border-[var(--teal)]/40"
                )}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Agent {idx + 1}
                </span>
                <span className="mt-1 text-sm font-bold text-[var(--fg)]">{ag.name}</span>
                <span className="mt-1 text-[11px] font-semibold text-[var(--teal)]">{ag.model}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[var(--fg)]">
              {selectedAgent.name}{" "}
              <span className="ml-1.5 text-xs font-semibold text-[var(--teal)]">
                ({selectedAgent.model})
              </span>
            </p>
            <p className="mt-1 text-sm text-[var(--muted)]">{selectedAgent.role}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
