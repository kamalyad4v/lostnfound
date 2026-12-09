"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Info } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { LoginForm } from "@/components/forms/auth-forms";

function LoginContent() {
  const params = useSearchParams();
  const returnTo = params.get("returnTo") || "/";
  const hasReturnTo = Boolean(params.get("returnTo"));

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      {hasReturnTo && (
        <div className="mb-5 flex items-center gap-2.5 rounded-2xl border border-[var(--teal)]/30 bg-[var(--teal-soft)]/70 px-4 py-3 text-sm font-medium text-[var(--teal)]">
          <Info className="h-4 w-4 shrink-0" />
          <span>Please log in to continue.</span>
        </div>
      )}

      <Card>
        <CardHeader>
          <h1 className="font-display text-2xl font-bold text-[var(--fg)]">
            Log in to Reunite AI
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Report lost or found items, verify ownership, and track handovers.
          </p>
        </CardHeader>
        <CardContent>
          <LoginForm returnTo={returnTo} />
          <p className="mt-5 text-center text-xs text-[var(--muted)]">
            Don&apos;t have an account?{" "}
            <Link
              href={`/signup${hasReturnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
              className="font-semibold text-[var(--teal)] hover:underline"
            >
              Sign up
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-4 py-14">Loading...</div>}>
      <LoginContent />
    </Suspense>
  );
}
