import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { CATEGORIES } from "./constants";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function timeAgo(dateIso?: string | null): string {
  if (!dateIso) return "recently";
  const then = new Date(dateIso).getTime();
  if (Number.isNaN(then)) return "recently";
  const diffSec = Math.max(1, Math.floor((Date.now() - then) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatDateTime(dateIso?: string | null): string {
  if (!dateIso) return "—";
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function getCategoryLabel(category: string): string {
  const found = CATEGORIES.find((c) => c.id === category);
  return found ? found.label : category.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
}

/** Apply Cloudinary f_auto,q_auto responsive transform when URL targets Cloudinary CDN. */
export function optimizeCloudinaryUrl(url: string, width = 800): string {
  if (!url || !url.includes("res.cloudinary.com") || !url.includes("/image/upload/")) {
    return url;
  }
  if (url.includes("/image/upload/f_auto")) return url;
  return url.replace("/image/upload/", `/image/upload/f_auto,q_auto,w_${width},c_limit/`);
}

/** Build descriptive alt text from AI vision/public metadata for accessible item thumbnails. */
export function buildItemAltText(item: {
  title: string;
  category: string;
  color?: string | null;
  location_node?: string;
  public_profile?: Record<string, unknown> | null;
  hidden_profile?: Record<string, unknown> | null;
}): string {
  const visual = typeof item.hidden_profile?.visual_description === "string"
    ? item.hidden_profile.visual_description.trim()
    : "";
  if (visual) return visual;
  const pubDesc = typeof item.public_profile?.public_description === "string"
    ? item.public_profile.public_description.trim()
    : "";
  if (pubDesc) return `${item.title} — ${pubDesc}`;
  const parts = [item.color, getCategoryLabel(item.category), item.location_node ? `near ${item.location_node}` : ""].filter(Boolean);
  return `${item.title} (${parts.join(" ")})`;
}
