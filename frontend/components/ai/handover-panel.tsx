"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { CalendarClock, CheckCircle2, KeyRound, MapPin, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api";
import type { Handover } from "@/lib/types";
import { Button } from "@/components/ui/button";

export function HandoverPanel({
  matchId,
  matchState,
  handover,
  viewerRole,
}: {
  matchId: string;
  matchState: string;
  handover: Handover;
  viewerRole: "admin" | "finder" | "claimant";
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [freshTokens, setFreshTokens] = useState<{ qr_token: string; otp_code: string; expires_at?: string | null } | null>(null);

  const displayQr = freshTokens?.qr_token || handover.qr_token || null;
  const displayOtp = freshTokens?.otp_code || handover.otp_code || null;

  const regenerateTokens = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<Handover>(`/matches/${matchId}/handover/regenerate`, {
        method: "POST",
      });
      if (res.qr_token && res.otp_code) {
        setFreshTokens({
          qr_token: res.qr_token,
          otp_code: res.otp_code,
          expires_at: res.expires_at,
        });
      }
      toast.success("Fresh single-use QR token and 6-digit OTP generated (valid 24h).");
      await qc.invalidateQueries({ queryKey: ["handover", matchId] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not generate handover tokens.");
    } finally {
      setBusy(false);
    }
  };

  const chooseSlot = async (slot: string) => {
    setBusy(true);
    try {
      await apiFetch(`/matches/${matchId}/handover/choose-slot`, {
        method: "POST",
        body: JSON.stringify({ slot }),
      });
      toast.success(`Pickup slot scheduled: ${slot}`);
      await qc.invalidateQueries({ queryKey: ["match", matchId] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not choose slot.");
    } finally {
      setBusy(false);
    }
  };

  const confirmHolder = async () => {
    setBusy(true);
    try {
      await apiFetch(`/matches/${matchId}/handover/holder-confirm`, { method: "POST" });
      toast.success("Marked as handed over!");
      await qc.invalidateQueries({ queryKey: ["match", matchId] });
      await qc.invalidateQueries({ queryKey: ["stats"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not confirm handover.");
    } finally {
      setBusy(false);
    }
  };

  const confirmOwner = async () => {
    setBusy(true);
    try {
      await apiFetch(`/matches/${matchId}/handover/owner-confirm`, { method: "POST" });
      toast.success("Receipt confirmed!");
      await qc.invalidateQueries({ queryKey: ["match", matchId] });
      await qc.invalidateQueries({ queryKey: ["stats"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not confirm receipt.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[var(--green)]/40 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 space-y-1">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--green)]">
          <ShieldCheck className="h-5 w-5" />
          {matchState === "closed"
            ? "Handover Complete — Case Closed"
            : handover.chosen_slot
            ? "Handover Scheduled"
            : "Ownership Verified — Schedule Handover"}
        </div>
        <p className="text-xs text-[var(--muted)]">{handover.instructions}</p>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
        <MapPin className="h-4 w-4 shrink-0 text-[var(--teal)] mt-0.5" />
        <div>
          <p className="font-bold text-[var(--fg)]">Pickup Location</p>
          <p className="text-[var(--muted)]">{handover.location}</p>
        </div>
      </div>

      {/* Slot Selection */}
      <div className="space-y-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--fg)]">
          <CalendarClock className="h-4 w-4 text-[var(--teal)]" />
          {handover.chosen_slot ? "Selected Pickup Slot" : "Choose a Pickup Slot"}
        </p>
        <div className="grid gap-2">
          {handover.slot_options.map((slot) => {
            const selected = handover.chosen_slot === slot;
            return (
              <button
                key={slot}
                type="button"
                data-testid="handover-slot-btn"
                disabled={busy || matchState === "closed" || viewerRole === "finder"}
                onClick={() => void chooseSlot(slot)}
                className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all cursor-pointer disabled:cursor-default ${
                  selected
                    ? "border-[var(--teal)] bg-[var(--teal-soft)]/70 text-[var(--teal)]"
                    : "border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] hover:border-[var(--teal)]/50"
                }`}
              >
                <span>{slot}</span>
                {selected && <CheckCircle2 className="h-4 w-4 text-[var(--teal)]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* QR Code & 6-Digit OTP */}
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-[var(--border)] bg-white p-5 text-center text-[#14213D]">
        {displayQr ? (
          <>
            <QRCodeSVG value={displayQr} size={140} level="M" aria-label="Handover verification QR code" />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Single-Use Handover Token
              </p>
              <p className="font-mono text-sm font-bold">{displayQr}</p>
            </div>
            {displayOtp && (
              <div className="w-full rounded-xl bg-[#FCEBD0] px-4 py-2.5">
                <p className="flex items-center justify-center gap-1.5 text-[11px] font-bold uppercase text-amber-900">
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> 6-Digit Owner OTP
                </p>
                <p
                  className="mt-0.5 font-mono text-2xl font-extrabold tracking-[0.25em] text-[#14213D]"
                  aria-live="polite"
                >
                  {displayOtp}
                </p>
              </div>
            )}
          </>
        ) : matchState === "closed" ? (
          <p className="text-xs font-medium text-slate-700">
            Single-use handover credentials have been redeemed and cleared.
          </p>
        ) : (
          <div className="space-y-2.5 w-full">
            <p className="text-xs text-slate-700 leading-relaxed">
              For security, OTP and QR tokens are stored only as HMAC hashes in our database. Issue a fresh single-use 24h code when you arrive at the pickup desk.
            </p>
            {(viewerRole === "claimant" || viewerRole === "admin") && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                disabled={busy}
                onClick={() => void regenerateTokens()}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                Generate Fresh QR &amp; 6-Digit OTP
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Dual Confirmation Buttons */}
      {matchState !== "closed" && (
        <div className="space-y-2 pt-1">
          {(viewerRole === "finder" || viewerRole === "admin") && (
            <Button
              variant="primary"
              className="w-full"
              disabled={busy || handover.holder_confirmed}
              onClick={() => void confirmHolder()}
            >
              {handover.holder_confirmed ? "Holder Confirmed ✓" : "Mark as handed over"}
            </Button>
          )}
          {(viewerRole === "claimant" || viewerRole === "admin") && (
            <Button
              variant="amber"
              className="w-full"
              disabled={busy || handover.owner_confirmed}
              onClick={() => void confirmOwner()}
            >
              {handover.owner_confirmed ? "Owner Confirmed ✓" : "Confirm received"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
