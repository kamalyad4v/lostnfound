export const BRAND = process.env.NEXT_PUBLIC_BRAND || "Reunite AI";
export const TAGLINE = "Lost it. Found it. Reunited.";
const rawApiUrl = process.env.NEXT_PUBLIC_API_URL;
export const API_BASE =
  rawApiUrl && !rawApiUrl.includes("localhost:8000") && !rawApiUrl.includes("127.0.0.1:8000")
    ? rawApiUrl
    : "/api";

export interface CategoryOption {
  id: string;
  label: string;
  icon: string;
}

export const CATEGORIES: CategoryOption[] = [
  { id: "wallet", label: "Wallet", icon: "Wallet" },
  { id: "phone", label: "Phone", icon: "Smartphone" },
  { id: "earphones", label: "Earphones", icon: "Headphones" },
  { id: "laptop", label: "Laptop", icon: "Laptop" },
  { id: "charger", label: "Charger", icon: "PlugZap" },
  { id: "keys", label: "Keys", icon: "KeyRound" },
  { id: "id_card", label: "ID Card", icon: "IdCard" },
  { id: "bag", label: "Backpack / Bag", icon: "Backpack" },
  { id: "bottle", label: "Water Bottle", icon: "CupSoda" },
  { id: "calculator", label: "Calculator", icon: "Calculator" },
  { id: "watch", label: "Watch", icon: "Watch" },
  { id: "glasses", label: "Glasses", icon: "Glasses" },
  { id: "book", label: "Book / Notebook", icon: "BookOpen" },
  { id: "stationery", label: "Stationery", icon: "PenTool" },
  { id: "clothing", label: "Clothing", icon: "Shirt" },
  { id: "umbrella", label: "Umbrella", icon: "Umbrella" },
  { id: "other", label: "Other", icon: "Package" },
];

export const ITEM_COLORS = [
  "black",
  "navy",
  "blue",
  "white",
  "grey",
  "silver",
  "red",
  "brown",
  "green",
  "yellow",
  "orange",
  "pink",
  "purple",
];

export const STATUS_META: Record<
  string,
  { label: string; bg: string; text: string; dot: string }
> = {
  processing: {
    label: "AI Processing",
    bg: "bg-sky-100 dark:bg-sky-950/60",
    text: "text-sky-800 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  open: {
    label: "Open",
    bg: "bg-[var(--amber-soft)] dark:bg-amber-950/50",
    text: "text-amber-900 dark:text-amber-300",
    dot: "bg-[var(--amber)]",
  },
  matched: {
    label: "Matched",
    bg: "bg-emerald-100 dark:bg-emerald-950/50",
    text: "text-emerald-800 dark:text-emerald-300",
    dot: "bg-[var(--green)]",
  },
  verifying: {
    label: "Verifying",
    bg: "bg-blue-100 dark:bg-blue-950/50",
    text: "text-blue-800 dark:text-blue-300",
    dot: "bg-blue-500",
  },
  verified: {
    label: "Verified",
    bg: "bg-emerald-100 dark:bg-emerald-950/50",
    text: "text-emerald-800 dark:text-emerald-300",
    dot: "bg-[var(--green)]",
  },
  needs_review: {
    label: "Security Review",
    bg: "bg-amber-100 dark:bg-amber-950/50",
    text: "text-amber-900 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  handover: {
    label: "Handover",
    bg: "bg-[var(--teal-soft)] dark:bg-teal-950/60",
    text: "text-[var(--teal)] dark:text-teal-300",
    dot: "bg-[var(--teal)]",
  },
  rejected: {
    label: "Rejected",
    bg: "bg-rose-100 dark:bg-rose-950/50",
    text: "text-rose-800 dark:text-rose-300",
    dot: "bg-[var(--red)]",
  },
  closed: {
    label: "Reunited / Closed",
    bg: "bg-slate-100 dark:bg-slate-800",
    text: "text-slate-700 dark:text-slate-300",
    dot: "bg-slate-500",
  },
  expired: {
    label: "Expired",
    bg: "bg-slate-100 dark:bg-slate-800",
    text: "text-slate-600 dark:text-slate-400",
    dot: "bg-slate-400",
  },
};

export const AGENT_PIPELINE_INFO = [
  {
    id: "intake",
    name: "Intake Agent",
    model: "Gemini Flash",
    role: "Normalizes free text, synonyms (earbuds = earphones), categories, and value tiers into strict JSON.",
  },
  {
    id: "vision",
    name: "Vision Agent",
    model: "Gemini Pro Vision",
    role: "Extracts visible brand, marks, OCR serials/names, detects sensitive IDs, and compares photos.",
  },
  {
    id: "matcher",
    name: "Matcher Agent",
    model: "Gemini Pro + Engine",
    role: "Explains why 8 independent deterministic signals (visual, text, OCR, geo, time, prior) agree or conflict.",
  },
  {
    id: "verification",
    name: "Verification Agent",
    model: "Gemini Pro / Flash",
    role: "Generates hidden-detail ownership questions + a decoy trap, then grades answers semantically.",
  },
  {
    id: "decision",
    name: "Decision Agent",
    model: "Policy + Flash",
    role: "Applies deterministic risk, tier, and high-value Security Desk routing rules with full auditability.",
  },
  {
    id: "coordinator",
    name: "Coordinator Agent",
    model: "Gemini Flash",
    role: "Drafts privacy-safe alerts for both parties and coordinates pickup slots with QR + 6-digit OTP.",
  },
];
