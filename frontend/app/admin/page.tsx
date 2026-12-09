"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api";
import type { AuditLogItem, MatchRecord } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";
import { AuthGuard } from "@/components/layout/auth-guard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";

interface AdminQueueResponse {
  matches: MatchRecord[];
  audit_logs: AuditLogItem[];
}

function AdminContent() {
  const qc = useQueryClient();
  const [rematching, setRematching] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [qrScanInput, setQrScanInput] = useState("");
  const [otpScanInput, setOtpScanInput] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, isLoading } = useQuery<AdminQueueResponse>({
    queryKey: ["admin-queue"],
    queryFn: () => apiFetch<AdminQueueResponse>("/admin/queue"),
    refetchInterval: 15_000,
  });

  const handleRematch = async () => {
    setRematching(true);
    try {
      const res = await apiFetch<{ items_rescanned: number; matches_touched: number }>(
        "/admin/rematch",
        { method: "POST" }
      );
      toast.success(
        `Continuous rematch complete: scanned ${res.items_rescanned} lost item(s).`
      );
      await qc.invalidateQueries({ queryKey: ["admin-queue"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Rematch failed.");
    } finally {
      setRematching(false);
    }
  };

  const handleDecision = async (matchId: string, decision: "approve" | "reject") => {
    const reason = (reasons[matchId] || "").trim() || `Security Desk ${decision}d claim`;
    setBusyId(matchId);
    try {
      await apiFetch(`/admin/matches/${matchId}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision, reason }),
      });
      toast.success(`Match ${decision}d.`);
      await qc.invalidateQueries({ queryKey: ["admin-queue"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Decision failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmHandover = async (matchId?: string) => {
    const otp = matchId ? otpInputs[matchId] : otpScanInput;
    const qrToken = matchId ? undefined : qrScanInput;
    if (!otp && !qrToken) {
      toast.error("Enter a 6-digit OTP or QR token.");
      return;
    }
    setBusyId(matchId || "desk-scan");
    try {
      await apiFetch("/admin/handover/confirm", {
        method: "POST",
        body: JSON.stringify({
          match_id: matchId || null,
          qr_token: qrToken || null,
          otp: otp || null,
        }),
      });
      toast.success("Handover confirmed & case closed!");
      setQrScanInput("");
      setOtpScanInput("");
      await qc.invalidateQueries({ queryKey: ["admin-queue"] });
      await qc.invalidateQueries({ queryKey: ["stats"] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Handover confirmation failed.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--amber-soft)] px-3 py-0.5 text-xs font-bold text-amber-900 dark:text-amber-300">
            <ShieldCheck className="h-3.5 w-3.5" /> Security Desk Console
          </span>
          <h1 className="mt-2 font-display text-3xl font-bold text-[var(--fg)]">
            Human Review &amp; Handover Queue
          </h1>
        </div>
        <Button
          variant="primary"
          disabled={rematching}
          onClick={() => void handleRematch()}
        >
          <RefreshCw className={`h-4 w-4 ${rematching ? "animate-spin" : ""}`} />
          Run Continuous Rematch
        </Button>
      </div>

      {/* Quick QR/OTP Scanner Box */}
      <Card>
        <CardHeader>
          <h2 className="font-display text-lg font-bold text-[var(--fg)]">
            Desk Handover Check-in (QR Token + OTP)
          </h2>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row gap-3">
          <Input
            placeholder="QR Token (e.g. REUNITE-A1B2C3...)"
            value={qrScanInput}
            onChange={(e) => setQrScanInput(e.target.value)}
          />
          <Input
            placeholder="6-digit OTP (optional if QR provided)"
            value={otpScanInput}
            onChange={(e) => setOtpScanInput(e.target.value)}
          />
          <Button
            variant="amber"
            disabled={busyId === "desk-scan"}
            onClick={() => void handleConfirmHandover()}
          >
            <KeyRound className="h-4 w-4" /> Confirm Handover
          </Button>
        </CardContent>
      </Card>

      {/* Active Queue */}
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
          Active Cases ({data?.matches.length ?? 0})
        </h2>
        {isLoading ? (
          <p className="text-sm text-[var(--muted)]">Loading queue...</p>
        ) : (data?.matches.length ?? 0) === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-[var(--muted)]">
              No active matches awaiting review or handover.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {data?.matches.map((m) => (
              <Card key={m.id}>
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-lg font-bold text-[var(--fg)]">
                        {m.lost_item?.title || m.found_item?.title || "Claim"}
                      </p>
                      <p className="text-xs text-[var(--muted)]">
                        Tier {m.tier} •{" "}
                        {m.confidence !== null && m.confidence !== undefined
                          ? `${Math.round(m.confidence * 100)}% confidence`
                          : "Manual Claim"}{" "}
                        • Risk {Math.round(m.risk_score * 100)}%
                      </p>
                    </div>
                    <StatusBadge status={m.state} />
                  </div>

                  <p className="text-xs text-[var(--muted)]">{m.explanation}</p>
                  {m.risk_flags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.risk_flags.map((f) => (
                        <span
                          key={f}
                          className="rounded-full bg-rose-100 dark:bg-rose-950/50 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--red)]"
                        >
                          {f}
                        </span>
                      ))}
                    </div>
                  )}

                  {m.state === "needs_review" && (
                    <div className="space-y-2 border-t border-[var(--border)] pt-3">
                      <Input
                        placeholder="Decision reason (for audit log)..."
                        value={reasons[m.id] || ""}
                        onChange={(e) =>
                          setReasons((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                      />
                      <div className="flex gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyId === m.id}
                          onClick={() => void handleDecision(m.id, "approve")}
                        >
                          <CheckCircle2 className="h-4 w-4" /> Approve
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busyId === m.id}
                          onClick={() => void handleDecision(m.id, "reject")}
                        >
                          <XCircle className="h-4 w-4" /> Reject
                        </Button>
                      </div>
                    </div>
                  )}

                  {(m.state === "verified" || m.state === "handover") && (
                    <div className="flex gap-2 border-t border-[var(--border)] pt-3">
                      <Input
                        placeholder="Enter owner's 6-digit OTP..."
                        value={otpInputs[m.id] || ""}
                        onChange={(e) =>
                          setOtpInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                      />
                      <Button
                        variant="amber"
                        size="sm"
                        disabled={busyId === m.id}
                        onClick={() => void handleConfirmHandover(m.id)}
                      >
                        Close Case
                      </Button>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <Link
                      href={`/matches/${m.id}`}
                      className="text-xs font-semibold text-[var(--teal)] hover:underline"
                    >
                      Inspect full match →
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Immutable Audit Log */}
      <Card>
        <CardHeader>
          <h2 className="font-display text-xl font-bold text-[var(--fg)]">
            Immutable Audit Log (Latest 40)
          </h2>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Entity</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2">Reason / Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(data?.audit_logs || []).map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-3 whitespace-nowrap text-[var(--muted)]">
                    {formatDateTime(log.ts)}
                  </td>
                  <td className="py-2 pr-3 font-semibold text-[var(--fg)]">{log.action}</td>
                  <td className="py-2 pr-3 font-mono text-[11px] text-[var(--muted)]">
                    {log.entity}:{log.entity_id.slice(0, 8)}
                  </td>
                  <td className="py-2 pr-3 text-[var(--muted)]">{log.actor.slice(0, 14)}</td>
                  <td className="py-2 text-[var(--muted)]">
                    {log.reason || JSON.stringify(log.after || {})}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

export default function AdminPage() {
  return (
    <AuthGuard requireAdmin>
      <AdminContent />
    </AuthGuard>
  );
}
