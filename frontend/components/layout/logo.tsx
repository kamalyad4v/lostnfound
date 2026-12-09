import Link from "next/link";
import { BRAND } from "@/lib/constants";

export function BrandLogo({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`inline-flex items-center gap-2.5 group ${className}`}>
      <svg
        width="34"
        height="34"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="transition-transform duration-200 group-hover:scale-105"
      >
        <rect width="36" height="36" rx="10" fill="var(--teal)" />
        <circle cx="16.5" cy="16.5" r="7.5" stroke="#FFFFFF" strokeWidth="2.4" />
        <path
          d="M13.5 16.5L15.7 18.7L20 14.2"
          stroke="var(--amber)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M22 22L27 27"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight text-[var(--fg)]">
        {BRAND}
      </span>
    </Link>
  );
}
