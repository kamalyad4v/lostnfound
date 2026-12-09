"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { BRAND } from "@/lib/constants";

const BeeHome = dynamic(() => import("./bee-home").then((m) => m.BeeHome), {
  ssr: false,
  loading: () => (
    <div className="min-h-screen bg-[#e7e3fb] text-[#0d0b1a] flex flex-col">
      <header className="flex items-center justify-between px-6 py-5">
        <span className="font-semibold text-lg">{BRAND}</span>
        <nav className="flex gap-6 text-sm" aria-label="Fallback navigation">
          <Link href="/lost" className="underline underline-offset-4">
            Lost Section
          </Link>
          <Link href="/found" className="underline underline-offset-4">
            Found Section
          </Link>
          <Link href="/login" className="font-semibold">
            Buzz in!
          </Link>
        </nav>
      </header>
      <main id="main-content" className="flex-1 flex flex-col items-center justify-center px-6 text-center">
        <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight">
          Lost it. Found it. Reunited by AI
        </h1>
        <p className="mt-4 max-w-md text-base text-[#3F3A59]">
          Six AI agents compare photos, descriptions, campus locations and timing in seconds.
        </p>
      </main>
    </div>
  ),
});

export function HomeShell() {
  return <BeeHome />;
}
