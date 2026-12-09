"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { SignupForm } from "@/components/forms/auth-forms";

function SignupContent() {
  const params = useSearchParams();
  const returnTo = params.get("returnTo") || "/";
  const hasReturnTo = Boolean(params.get("returnTo"));

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <Card>
        <CardHeader>
          <h1 className="font-display text-2xl font-bold text-[var(--fg)]">
            Create your account
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Join Aurora University&apos;s AI-powered Lost &amp; Found network in 60 seconds.
          </p>
        </CardHeader>
        <CardContent>
          <SignupForm returnTo={returnTo} />
          <p className="mt-5 text-center text-xs text-[var(--muted)]">
            Already registered?{" "}
            <Link
              href={`/login${hasReturnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`}
              className="font-semibold text-[var(--teal)] hover:underline"
            >
              Log in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-4 py-12">Loading...</div>}>
      <SignupContent />
    </Suspense>
  );
}
