"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api";
import { CATEGORIES, ITEM_COLORS } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Stepper } from "@/components/ui/stepper";
import { CategoryIcon } from "@/components/items/category-icon";
import { PhotoDropzone } from "./photo-dropzone";
import { ChipInput } from "./chip-input";
import { LocationPicker } from "./location-picker";
import { DateTimeWindowPicker } from "./datetime-window-picker";

function toLocalInputString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function ReportWizard({ type }: { type: "lost" | "found" }) {
  const router = useRouter();
  const isLost = type === "lost";
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const now = new Date();
  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 3600 * 1000);

  // Step 1
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("wallet");
  const [color, setColor] = useState("black");
  const [brand, setBrand] = useState("");
  const [description, setDescription] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const [photoPublic, setPhotoPublic] = useState(true);

  // Step 2 (Private)
  const [contents, setContents] = useState<string[]>([]);
  const [marks, setMarks] = useState<string[]>([]);
  const [identifierText, setIdentifierText] = useState("");
  const [extraNote, setExtraNote] = useState("");

  // Step 3 (Where & When)
  const [locationNode, setLocationNode] = useState("LIBRARY");
  const [locationText, setLocationText] = useState("");
  const [timeFrom, setTimeFrom] = useState(toLocalInputString(twentyFourHoursAgo));
  const [timeTo, setTimeTo] = useState(toLocalInputString(now));
  const [foundAt, setFoundAt] = useState(toLocalInputString(now));
  const [itemHolder, setItemHolder] = useState<"finder" | "security_desk" | "original_place">(
    "security_desk"
  );

  // Step 4
  const [consent, setConsent] = useState(true);

  const steps = [
    "What is it?",
    "Private details",
    "Where & when",
    "Review & submit",
  ];

  const validateStep = (): boolean => {
    if (step === 0) {
      if (title.trim().length < 2) {
        toast.error("Please enter a short item title (at least 2 characters).");
        return false;
      }
      if (description.trim().length < 6) {
        toast.error("Please add a brief description (at least 6 characters).");
        return false;
      }
    }
    if (step === 2) {
      if (isLost && new Date(timeFrom) > new Date(timeTo)) {
        toast.error("'Last seen from' must be earlier than 'Last seen until'.");
        return false;
      }
    }
    if (step === 3 && !consent) {
      toast.error("Please confirm the accuracy checkbox before submitting.");
      return false;
    }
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

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="mb-6 space-y-1">
        <span
          className={`inline-block rounded-full px-3 py-0.5 text-xs font-bold uppercase ${
            isLost
              ? "bg-[var(--amber-soft)] text-amber-900 dark:text-amber-300"
              : "bg-[var(--teal-soft)] text-[var(--teal)]"
          }`}
        >
          {isLost ? "Add Your Lost Item" : "Report Found Item"}
        </span>
        <h1 className="font-display text-3xl font-bold text-[var(--fg)]">
          {isLost ? "Tell us what you lost" : "Help return a found item"}
        </h1>
        <p className="text-sm text-[var(--muted)]">
          {isLost
            ? "Our AI agents will scan found items first; if no match is found, your report stays active in the Lost section."
            : "Our AI agents will check lost reports immediately; if no match exists, a privacy-redacted listing goes to the Found section."}
        </p>
      </div>

      <Stepper steps={steps} currentStep={step} />

      <Card>
        <CardContent className="p-6 sm:p-8 space-y-6">
          {/* STEP 1 */}
          {step === 0 && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <label htmlFor="item-title" className="text-xs font-semibold text-[var(--fg)]">
                  Item Title *
                </label>
                <Input
                  id="item-title"
                  placeholder={
                    isLost
                      ? "e.g. Black Fastrack wallet"
                      : "e.g. Black leather bifold wallet"
                  }
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--fg)]">Category *</label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {CATEGORIES.map((c) => {
                    const active = category === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCategory(c.id)}
                        className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-center transition-all cursor-pointer ${
                          active
                            ? "border-[var(--teal)] bg-[var(--teal-soft)]/70 text-[var(--teal)] shadow-xs"
                            : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                        }`}
                      >
                        <CategoryIcon category={c.id} className="h-4 w-4" />
                        <span className="text-[11px] font-semibold leading-tight">{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="item-color" className="text-xs font-semibold text-[var(--fg)]">
                    Primary Color
                  </label>
                  <select
                    id="item-color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-sm capitalize text-[var(--fg)] focus:border-[var(--teal)] focus:outline-none"
                  >
                    {ITEM_COLORS.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="item-brand" className="text-xs font-semibold text-[var(--fg)]">
                    Brand <span className="text-[var(--muted)]">(optional)</span>
                  </label>
                  <Input
                    id="item-brand"
                    placeholder="e.g. Fastrack, boAt, Casio, HP"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="item-desc" className="text-xs font-semibold text-[var(--fg)]">
                  Short Description *
                </label>
                <Textarea
                  id="item-desc"
                  placeholder="Describe the item's appearance and how/where it went missing or was spotted..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-[var(--fg)]">
                  Photos <span className="text-[var(--muted)]">(optional, strongly recommended)</span>
                </label>
                <PhotoDropzone files={photos} onChange={setPhotos} />
              </div>

              {!isLost && (
                <label className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs font-medium text-[var(--fg)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={photoPublic}
                    onChange={(e) => setPhotoPublic(e.target.checked)}
                    className="h-4 w-4 accent-[var(--teal)]"
                  />
                  Show first photo publicly (automatically hidden if our Vision Agent detects an ID card or face)
                </label>
              )}
            </div>
          )}

          {/* STEP 2 */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="flex items-start gap-3 rounded-2xl border border-[var(--teal)]/30 bg-[var(--teal-soft)]/60 p-4 text-xs text-[var(--fg)]">
                <Lock className="h-4 w-4 shrink-0 text-[var(--teal)] mt-0.5" />
                <div>
                  <p className="font-bold">These details stay strictly private</p>
                  <p className="mt-0.5 text-[var(--muted)]">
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

              <div className="space-y-1.5">
                <label htmlFor="item-ident" className="text-xs font-semibold text-[var(--fg)]">
                  Engraved / printed name, roll number, or serial{" "}
                  <span className="text-[var(--muted)]">(optional)</span>
                </label>
                <Input
                  id="item-ident"
                  placeholder="e.g. RAVI, 252U1R1042, or last 4 of serial"
                  value={identifierText}
                  onChange={(e) => setIdentifierText(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="item-extra" className="text-xs font-semibold text-[var(--fg)]">
                  Anything else only the owner would know{" "}
                  <span className="text-[var(--muted)]">(optional)</span>
                </label>
                <Input
                  id="item-extra"
                  placeholder="e.g. lock-screen wallpaper, keychain color"
                  value={extraNote}
                  onChange={(e) => setExtraNote(e.target.value)}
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
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--fg)]">
                    Where is the item right now? *
                  </label>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {[
                      { id: "security_desk", label: "Handed to Security Desk" },
                      { id: "finder", label: "Keeping it safely with me" },
                      { id: "original_place", label: "Left at original place" },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setItemHolder(
                            opt.id as "finder" | "security_desk" | "original_place"
                          )
                        }
                        className={`rounded-xl border p-3 text-left text-xs font-semibold transition-all cursor-pointer ${
                          itemHolder === opt.id
                            ? "border-[var(--teal)] bg-[var(--teal-soft)]/70 text-[var(--teal)]"
                            : "border-[var(--border)] bg-[var(--bg)] text-[var(--fg)]"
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
              <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                Review your {type} report
              </h2>

              <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[var(--muted)]">Title</span>
                    <p className="font-bold text-[var(--fg)]">{title}</p>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Category / Color</span>
                    <p className="font-bold capitalize text-[var(--fg)]">
                      {category.replace("_", " ")} • {color}
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Campus Node</span>
                    <p className="font-bold text-[var(--fg)]">{locationNode}</p>
                  </div>
                  <div>
                    <span className="text-[var(--muted)]">Private Details</span>
                    <p className="font-bold text-[var(--fg)]">
                      {marks.length} mark(s), {contents.length} content(s)
                    </p>
                  </div>
                </div>
                <div>
                  <span className="text-[var(--muted)]">Description</span>
                  <p className="mt-0.5 text-[var(--fg)]">{description}</p>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[var(--fg)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--teal)]"
                />
                <span>
                  I confirm these details are accurate to the best of my knowledge and agree to campus privacy &amp; verification guidelines.
                </span>
              </label>
            </div>
          )}

          {/* Navigation Controls */}
          <div className="flex items-center justify-between border-t border-[var(--border)] pt-5">
            <Button
              type="button"
              variant="outline"
              disabled={step === 0 || submitting}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              <ArrowLeft className="h-4 w-4" /> Back
            </Button>

            {step < 3 ? (
              <Button type="button" variant="primary" onClick={handleNext}>
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="button"
                variant={isLost ? "amber" : "primary"}
                size="lg"
                disabled={submitting}
                onClick={() => void handleSubmit()}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Submit &amp; Run AI Matching
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
