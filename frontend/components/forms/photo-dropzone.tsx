"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { ImagePlus, X } from "lucide-react";
import { toast } from "sonner";

const MAX_FILES = 4;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

export function PhotoDropzone({
  files,
  onChange,
}: {
  files: File[];
  onChange: (next: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    const valid: File[] = [...files];
    for (const f of Array.from(incoming)) {
      if (valid.length >= MAX_FILES) {
        toast.error(`Maximum ${MAX_FILES} photos allowed.`);
        break;
      }
      if (!ALLOWED.has(f.type)) {
        toast.error(`'${f.name}' is not a supported JPG, PNG, or WebP image.`);
        continue;
      }
      if (f.size > MAX_BYTES) {
        toast.error(`'${f.name}' exceeds the 5 MB size limit.`);
        continue;
      }
      valid.push(f);
    }
    onChange(valid);
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors cursor-pointer ${
          dragging
            ? "border-[#1E1B1A] bg-[#E8DCC4]/60"
            : "border-[rgba(30,27,26,0.35)] bg-[#FAF5EC]/70 hover:border-[#1E1B1A]"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        <ImagePlus className="h-7 w-7 text-[#5B3BD1] mb-2" />
        <p className="text-sm font-medium text-[#1E1B1A]">
          Drop photos here or click to upload
        </p>
        <p
          className="mt-1 text-[11px] uppercase tracking-wider text-[rgba(30,27,26,0.62)]"
          style={{ fontFamily: "var(--font-mono-silk)" }}
        >
          Recommended · AI Vision &amp; OCR match · Up to 4 JPG/PNG/WebP (5 MB max)
        </p>
      </div>

      {files.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {files.map((file, idx) => {
            const url = URL.createObjectURL(file);
            return (
              <div
                key={`${file.name}-${idx}`}
                className="relative overflow-hidden border border-[rgba(30,27,26,0.2)] bg-[#EFE6D6] p-1.5"
              >
                <Image
                  src={url}
                  alt={file.name}
                  width={240}
                  height={96}
                  unoptimized
                  className="h-24 w-full object-cover"
                  onLoad={() => URL.revokeObjectURL(url)}
                />
                <button
                  type="button"
                  aria-label={`Remove ${file.name}`}
                  onClick={() => onChange(files.filter((_, i) => i !== idx))}
                  className="absolute right-2.5 top-2.5 rounded-full bg-[#1E1B1A]/85 p-1 text-white hover:bg-[#1E1B1A] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
