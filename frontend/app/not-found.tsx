import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center justify-center px-4 py-24 text-center space-y-4">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--teal-soft)] text-[var(--teal)]">
        <Compass className="h-8 w-8" />
      </div>
      <h1 className="font-display text-3xl font-bold text-[var(--fg)]">Page not found</h1>
      <p className="text-sm text-[var(--muted)]">
        Looks like this route wandered off campus. Let&apos;s get you back to Reunite AI.
      </p>
      <div className="flex gap-3 pt-2">
        <Link href="/">
          <Button variant="primary">Back Home</Button>
        </Link>
        <Link href="/lost">
          <Button variant="outline">Browse Lost Section</Button>
        </Link>
      </div>
    </div>
  );
}
