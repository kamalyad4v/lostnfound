"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Lock,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { apiFetch, ApiError } from "@/lib/api";
import { BRAND, CATEGORIES, ITEM_COLORS } from "@/lib/constants";
import { Stepper } from "@/components/ui/stepper";
import { CategoryIcon } from "@/components/items/category-icon";
import { PhotoDropzone } from "./photo-dropzone";
import { ChipInput } from "./chip-input";
import { LocationPicker } from "./location-picker";
import { DateTimeWindowPicker } from "./datetime-window-picker";
import "./report-wizard.css";

function toLocalInputString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function ReportWizard({ type }: { type: "lost" | "found" }) {
  const router = useRouter();
  const { user } = useAuth();
  const isLost = type === "lost";
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const [now] = useState(() => new Date());
  const [twentyFourHoursAgo] = useState(() => new Date(Date.now() - 24 * 3600 * 1000));

  // Step 1
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("wallet");
  const [color, setColor] = useState("black");
  const [brand, setBrand] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoPublic, setPhotoPublic] = useState(true);

  const previewUrl = useMemo(
    () => (photos[0] ? URL.createObjectURL(photos[0]) : null),
    [photos]
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Step 2 (Private)
  const [contents, setContents] = useState<string[]>([]);
  const [marks, setMarks] = useState<string[]>([]);
  const [identifierText, setIdentifierText] = useState("");
  const [extraNote, setExtraNote] = useState("");

  // Step 3 (Where & When)
  const [locationNode, setLocationNode] = useState("LIBRARY");
  const [locationText, setLocationText] = useState("");
  const [timeFrom, setTimeFrom] = useState(() => toLocalInputString(twentyFourHoursAgo));
  const [timeTo, setTimeTo] = useState(() => toLocalInputString(now));
  const [foundAt, setFoundAt] = useState(() => toLocalInputString(now));
  const [itemHolder, setItemHolder] = useState<"finder" | "security_desk" | "original_place">(
    "security_desk"
  );

  // Step 4
  const [consent, setConsent] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{ title?: string; description?: string; timeFrom?: string; consent?: string }>({});

  const steps = [
    "What is it?",
    "Private details",
    "Where & when",
    "Review & submit",
  ];

  const validateStep = (): boolean => {
    const nextErrs: { title?: string; description?: string; timeFrom?: string; consent?: string } = {};
    if (step === 0) {
      if (title.trim().length < 2) {
        const msg = "Please enter a short item title (at least 2 characters).";
        nextErrs.title = msg;
        setFieldErrors(nextErrs);
        toast.error(msg);
        return false;
      }
      if (description.trim().length < 6) {
        const msg = "Please add a brief description (at least 6 characters).";
        nextErrs.description = msg;
        setFieldErrors(nextErrs);
        toast.error(msg);
        return false;
      }
    }
    if (step === 2) {
      if (isLost && new Date(timeFrom) > new Date(timeTo)) {
        const msg = "'Last seen from' must be earlier than 'Last seen until'.";
        nextErrs.timeFrom = msg;
        setFieldErrors(nextErrs);
        toast.error(msg);
        return false;
      }
    }
    if (step === 3 && !consent) {
      const msg = "Please confirm the accuracy checkbox before submitting.";
      nextErrs.consent = msg;
      setFieldErrors(nextErrs);
      toast.error(msg);
      return false;
    }
    setFieldErrors({});
    return true;
  };

  const handleNext = () => {
    if (validateStep()) setStep((s) => Math.min(3, s + 1));
  };

  const handleSubmit = async () => {
    if (!validateStep()) return;
    setSubmitting(true);
    try {
      const form = new FormData();
      form.append("type", type);
      form.append("title", title.trim());
      form.append("category", category);
      form.append("color", color);
      if (brand.trim()) form.append("brand", brand.trim());
      const fullDesc = extraNote.trim()
        ? `${description.trim()} (${extraNote.trim()})`
        : description.trim();
      form.append("description", fullDesc);
      form.append("location_node", locationNode);
      if (locationText.trim()) form.append("location_text", locationText.trim());

      if (isLost) {
        form.append("time_from", new Date(timeFrom).toISOString());
        form.append("time_to", new Date(timeTo).toISOString());
      } else {
        form.append("found_at", new Date(foundAt).toISOString());
        form.append("photo_public", String(photoPublic));
        form.append("item_holder", itemHolder);
      }

      form.append("contents", JSON.stringify(contents));
      form.append("marks", JSON.stringify(marks));
      if (identifierText.trim()) {
        form.append(
          "identifiers",
          JSON.stringify([{ kind: "other", value: identifierText.trim() }])
        );
      }
      for (const file of photos) {
        form.append("photos", file);
      }

      const res = await apiFetch<{ report_id: string }>("/items", {
        method: "POST",
        body: form,
      });
      toast.success("Report submitted! Launching multi-agent AI matching...");
      router.push(`/reports/${res.report_id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not submit report.");
      setSubmitting(false);
    }
  };

  const catLabel = CATEGORIES.find((c) => c.id === category)?.label || category;

  return (
    <div className="atelier-wizard">
      {/* Cohesive Silk Atelier Navigation Header */}
      <header className="w-nav">
        <Link href="/" className="w-logo">
          {BRAND}
        </Link>
        <nav aria-label="Atelier navigation" className="w-nav-links">
          <Link href="/lost">Lost Section</Link>
          <Link href="/found">Found Section</Link>
          <Link href="/lost/new" className={isLost ? "active" : ""}>
            Add Your Lost Item
          </Link>
          <Link href="/found/new" className={!isLost ? "active" : ""}>
            Report Found Item
          </Link>
        </nav>

        <div className="w-nav-right">
          <span className="hidden sm:inline-flex w-pill-tag">
            <Sparkles className="h-3 w-3 text-[#5B3BD1]" />
            Multi-Agent Intake
          </span>
          <Link
            href={user ? "/profile" : `/login?returnTo=${encodeURIComponent(isLost ? "/lost/new" : "/found/new")}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[rgba(30,27,26,0.3)] bg-white/70 px-3 text-xs font-medium text-[#1E1B1A] hover:border-[#1E1B1A] transition-colors"
            style={{ fontFamily: "var(--font-mono-silk)" }}
          >
            <UserIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{user ? "MY PROFILE" : "LOG IN"}</span>
          </Link>
        </div>
      </header>

      <div className="relative z-10 mx-auto max-w-6xl px-4 py-10 sm:px-8 lg:py-12">
        <div className="grid gap-10 lg:grid-cols-[340px_1fr] lg:items-start">
          {/* Left Sticky Editorial Column + Live Gallery Portrait Mat */}
          <aside className="space-y-6 lg:sticky lg:top-24">
            <div className="space-y-3">
              <span className="w-pill-tag">
                <span
                  className={`h-2 w-2 rounded-full ${
                    isLost ? "bg-[#F2A541]" : "bg-[#5B3BD1]"
                  }`}
                />
                {isLost ? "Add Your Lost Item" : "Report Found Item"}
              </span>

              <h1 className="w-cond text-4xl sm:text-5xl font-semibold uppercase tracking-tight leading-[0.95] text-[#1E1B1A]">
                {isLost ? "Tell us what you lost" : "Help return a found item"}
              </h1>

              <p className="text-[15px] leading-relaxed text-[rgba(30,27,26,0.68)]">
                {isLost
                  ? "Our AI agents scan the Found Archive across visual embeddings, OCR text, and campus walking distance immediately."
                  : "Our AI agents compare this report against active Lost dispatches while shielding sensitive details from public view."}
              </p>
            </div>

            {/* Live Gallery Portrait Mat Preview */}
            <div className="w-mat p-4 hidden sm:block">
              <div className="aspect-[4/3] w-full overflow-hidden border border-[rgba(30,27,26,0.12)] bg-[#FAF5EC] flex items-center justify-center relative">
                {previewUrl ? (
                  <Image
                    src={previewUrl}
                    alt={title || "Item photo preview"}
                    width={420}
                    height={315}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-center px-4">
                    <CategoryIcon category={category} className="h-10 w-10 text-[#1E1B1A]/65" />
                    <span className="w-mono text-[10px] uppercase tracking-widest text-[var(--ink-60)]">
                      {previewUrl ? "Photo attached" : "Archival Preview · Add Photo"}
                    </span>
                  </div>
                )}
                <span className="w-mono absolute left-2.5 top-2.5 bg-[#1E1B1A] px-2 py-0.5 text-[9px] uppercase tracking-widest text-white">
                  {isLost ? "LOST DISPATCH" : "FOUND ARCHIVE"}
                </span>
              </div>

              <div className="mt-3.5 space-y-1">
                <p className="w-serif text-base font-medium text-[#1E1B1A] truncate">
                  {title.trim() || (isLost ? "Untitled lost item" : "Untitled found item")}
                </p>
                <p className="w-serif text-xs italic text-[var(--ink-60)]">
                  {catLabel} · {color} {brand.trim() ? `· ${brand.trim()}` : ""}
                </p>
                <div className="flex items-center justify-between pt-2 border-t border-[rgba(30,27,26,0.18)] w-mono text-[10px] uppercase tracking-wider text-[var(--ink-60)]">
                  <span>{locationNode}</span>
                  <span>
                    {marks.length + contents.length} private clues
                  </span>
                </div>
              </div>
            </div>
          </aside>

          {/* Right Paper-White Atelier Form Sheet */}
          <div className="w-card rounded-2xl p-6 sm:p-9">
            <Stepper steps={steps} currentStep={step} variant="silk" />

            <div className="space-y-6">
              {/* STEP 1 */}
              {step === 0 && (
                <div className="space-y-5">
                  <div>
                    <label htmlFor="item-title" className="w-label">
                      Item Title *
                    </label>
                    <input
                      id="item-title"
                      placeholder={
                        isLost
                          ? "e.g. Black Fastrack wallet"
                          : "e.g. Black leather bifold wallet"
                      }
                      value={title}
                      aria-invalid={Boolean(fieldErrors.title)}
                      aria-describedby={fieldErrors.title ? "item-title-error" : undefined}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        if (fieldErrors.title) setFieldErrors((p) => ({ ...p, title: undefined }));
                      }}
                      className="w-input h-11"
                    />
                    {fieldErrors.title && (
                      <p id="item-title-error" role="alert" className="mt-1 text-xs font-medium text-[#B91C1C]">
                        {fieldErrors.title}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="w-label">Category *</label>
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {CATEGORIES.map((c) => {
                        const active = category === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setCategory(c.id)}
                            className={`w-chip flex flex-col items-center justify-center gap-1.5 rounded-lg p-2.5 text-center ${
                              active ? "on" : ""
                            }`}
                          >
                            <CategoryIcon category={c.id} className="h-4 w-4" />
                            <span className="text-[10px] font-medium leading-tight uppercase">
                              {c.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="item-color" className="w-label">
                        Primary Color
                      </label>
                      <select
                        id="item-color"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="w-select h-11 capitalize"
                      >
                        {ITEM_COLORS.map((col) => (
                          <option key={col} value={col}>
                            {col}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="item-brand" className="w-label">
                        Brand <span className="text-[var(--ink-60)]">(optional)</span>
                      </label>
                      <input
                        id="item-brand"
                        placeholder="e.g. Fastrack, boAt, Casio, HP"
                        value={brand}
                        onChange={(e) => setBrand(e.target.value)}
                        className="w-input h-11"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="item-desc" className="w-label">
                      Short Description *
                    </label>
                    <textarea
                      id="item-desc"
                      rows={3}
                      placeholder="Describe the item's appearance and how/where it went missing or was spotted..."
                      value={description}
                      aria-invalid={Boolean(fieldErrors.description)}
                      aria-describedby={fieldErrors.description ? "item-desc-error" : undefined}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        if (fieldErrors.description) setFieldErrors((p) => ({ ...p, description: undefined }));
                      }}
                      className="w-textarea min-h-[104px]"
                    />
                    {fieldErrors.description && (
                      <p id="item-desc-error" role="alert" className="mt-1 text-xs font-medium text-[#B91C1C]">
                        {fieldErrors.description}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="w-label">
                      Photos <span className="text-[var(--ink-60)]">(optional, strongly recommended)</span>
                    </label>
                    <PhotoDropzone files={photos} onChange={setPhotos} />
                  </div>

                  {!isLost && (
                    <label className="flex items-center gap-3 rounded-lg border border-[rgba(30,27,26,0.2)] bg-[#FAF5EC] p-3.5 text-sm text-[#1E1B1A] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={photoPublic}
                        onChange={(e) => setPhotoPublic(e.target.checked)}
                        className="h-4 w-4 accent-[#1E1B1A]"
                      />
                      <span>
                        Show first photo publicly (automatically hidden if our Vision Agent detects an ID card or face)
                      </span>
                    </label>
                  )}
                </div>
              )}

              {/* STEP 2 */}
              {step === 1 && (
                <div className="space-y-5">
                  <div className="flex items-start gap-3 rounded-xl border border-[#5B3BD1]/25 bg-[#E7E3FB]/55 p-4 text-sm text-[#1E1B1A]">
                    <Lock className="h-4 w-4 shrink-0 text-[#5B3BD1] mt-1" />
                    <div>
                      <p className="w-mono text-xs font-semibold uppercase tracking-wider text-[#1E1B1A]">
                        These details stay strictly private
                      </p>
                      <p className="mt-1 text-sm text-[rgba(30,27,26,0.72)]">
                        {isLost
                          ? "Used internally by our matching engine and never exposed on public Found listings."
                          : "These become the verification ground truth. Our Verification Agent generates ownership questions from them."}
                      </p>
                    </div>
                  </div>

                  <ChipInput
                    label="Contents inside / attached accessories"
                    placeholder="e.g. college ID card, metro card (press Enter)"
                    values={contents}
                    onChange={setContents}
                  />

                  <ChipInput
                    label="Distinguishing marks, stickers, or scratches"
                    placeholder="e.g. scratch near zip, blue sticker (press Enter)"
                    values={marks}
                    onChange={setMarks}
                  />

                  <div>
                    <label htmlFor="item-ident" className="w-label">
                      Engraved / printed name, roll number, or serial{" "}
                      <span className="text-[var(--ink-60)]">(optional)</span>
                    </label>
                    <input
                      id="item-ident"
                      placeholder="e.g. RAVI, 252U1R1042, or last 4 of serial"
                      value={identifierText}
                      onChange={(e) => setIdentifierText(e.target.value)}
                      className="w-input h-11"
                    />
                  </div>

                  <div>
                    <label htmlFor="item-extra" className="w-label">
                      Anything else only the owner would know{" "}
                      <span className="text-[var(--ink-60)]">(optional)</span>
                    </label>
                    <input
                      id="item-extra"
                      placeholder="e.g. lock-screen wallpaper, keychain color"
                      value={extraNote}
                      onChange={(e) => setExtraNote(e.target.value)}
                      className="w-input h-11"
                    />
                  </div>
                </div>
              )}

              {/* STEP 3 */}
              {step === 2 && (
                <div className="space-y-5">
                  <LocationPicker
                    node={locationNode}
                    locationText={locationText}
                    onNodeChange={setLocationNode}
                    onTextChange={setLocationText}
                  />

                  <DateTimeWindowPicker
                    mode={type}
                    timeFrom={timeFrom}
                    timeTo={timeTo}
                    foundAt={foundAt}
                    onTimeFromChange={setTimeFrom}
                    onTimeToChange={setTimeTo}
                    onFoundAtChange={setFoundAt}
                  />

                  {!isLost && (
                    <div>
                      <label className="w-label">Where is the item right now? *</label>
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        {[
                          { id: "security_desk", label: "Handed to Security Desk" },
                          { id: "finder", label: "Keeping it safely with me" },
                          { id: "original_place", label: "Left at original place" },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={itemHolder === opt.id}
                            onClick={() =>
                              setItemHolder(
                                opt.id as "finder" | "security_desk" | "original_place"
                              )
                            }
                            className={`w-chip rounded-lg p-3.5 text-left text-xs ${
                              itemHolder === opt.id ? "on" : ""
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4 */}
              {step === 3 && (
                <div className="space-y-5">
                  <h2 className="w-cond text-2xl font-semibold uppercase tracking-tight text-[#1E1B1A]">
                    Review your {type} report
                  </h2>

                  <div className="rounded-xl border border-[rgba(30,27,26,0.2)] bg-[#FAF5EC] p-5 space-y-4 text-sm">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <span className="w-mono text-[10px] uppercase tracking-wider text-[rgba(30,27,26,0.58)]">
                          Title
                        </span>
                        <p className="font-medium text-[#1E1B1A] mt-0.5">{title}</p>
                      </div>
                      <div>
                        <span className="w-mono text-[10px] uppercase tracking-wider text-[rgba(30,27,26,0.58)]">
                          Category / Color
                        </span>
                        <p className="font-medium capitalize text-[#1E1B1A] mt-0.5">
                          {category.replace("_", " ")} • {color}
                        </p>
                      </div>
                      <div>
                        <span className="w-mono text-[10px] uppercase tracking-wider text-[rgba(30,27,26,0.58)]">
                          Campus Node
                        </span>
                        <p className="font-medium text-[#1E1B1A] mt-0.5">{locationNode}</p>
                      </div>
                      <div>
                        <span className="w-mono text-[10px] uppercase tracking-wider text-[rgba(30,27,26,0.58)]">
                          Private Details
                        </span>
                        <p className="font-medium text-[#1E1B1A] mt-0.5">
                          {marks.length} mark(s), {contents.length} content(s)
                        </p>
                      </div>
                    </div>
                    <div className="pt-3 border-t border-[rgba(30,27,26,0.12)]">
                      <span className="w-mono text-[10px] uppercase tracking-wider text-[rgba(30,27,26,0.58)]">
                        Description
                      </span>
                      <p className="mt-1 text-[#1E1B1A] leading-relaxed">{description}</p>
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 text-sm text-[#1E1B1A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(e) => setConsent(e.target.checked)}
                      className="mt-1 h-4 w-4 accent-[#1E1B1A]"
                    />
                    <span>
                      I confirm these details are accurate to the best of my knowledge and agree to campus privacy &amp; verification guidelines.
                    </span>
                  </label>
                </div>
              )}

              {/* Navigation Controls */}
              <div className="flex items-center justify-between border-t border-[rgba(30,27,26,0.16)] pt-6">
                <button
                  type="button"
                  disabled={step === 0 || submitting}
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                  className="w-btn-outline rounded-lg"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back
                </button>

                {step < 3 ? (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="w-cta rounded-lg"
                  >
                    Continue <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmit()}
                    className="w-cta rounded-lg"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Submit &amp; Run AI Matching
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
