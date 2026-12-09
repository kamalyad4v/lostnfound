import crypto from "node:crypto";
import sharp from "sharp";
import { getServerConfig } from "./config";
import { ApiHttpError } from "./security";

export const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_ITEM = 4;
export const MAX_DIMENSION = 1600;
export const MAX_PIXELS = 36_000_000;

export function cloudinaryConfigured(): boolean {
  const cfg = getServerConfig();
  if (cfg.TESTING || !cfg.CLOUDINARY_CLOUD_NAME) return false;
  const hasSigned = Boolean(cfg.CLOUDINARY_API_KEY && cfg.CLOUDINARY_API_SECRET);
  const hasUnsigned = Boolean(cfg.CLOUDINARY_UPLOAD_PRESET);
  return hasSigned || hasUnsigned;
}

function signCloudinary(params: Record<string, string>, apiSecret: string): string {
  const sorted = Object.keys(params)
    .filter((k) => params[k])
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return crypto.createHash("sha1").update(`${sorted}${apiSecret}`, "utf-8").digest("hex");
}

export async function uploadBytesToCloudinary(
  rawBytes: Buffer,
  filename: string,
  mimeType: string,
  subfolder = "items"
): Promise<string> {
  const cfg = getServerConfig();
  const folder = `${cfg.CLOUDINARY_FOLDER.replace(/^\/+|\/+$/g, "")}/${subfolder}`.replace(/^\/+|\/+$/g, "");
  const endpoint = `https://api.cloudinary.com/v1_1/${cfg.CLOUDINARY_CLOUD_NAME}/image/upload`;

  const form = new FormData();
  form.append("folder", folder);
  if (cfg.CLOUDINARY_API_KEY && cfg.CLOUDINARY_API_SECRET) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    form.append("timestamp", timestamp);
    form.append("api_key", cfg.CLOUDINARY_API_KEY);
    form.append("signature", signCloudinary({ folder, timestamp }, cfg.CLOUDINARY_API_SECRET));
  } else if (cfg.CLOUDINARY_UPLOAD_PRESET) {
    form.append("upload_preset", cfg.CLOUDINARY_UPLOAD_PRESET);
  }
  form.append("file", new Blob([new Uint8Array(rawBytes)], { type: mimeType }), filename);

  const resp = await fetch(endpoint, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(25_000),
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => "");
    throw new ApiHttpError(
      502,
      "CLOUDINARY_UPLOAD_FAILED",
      `Cloudinary upload failed (${resp.status}): ${errText.slice(0, 200)}`
    );
  }
  const data = (await resp.json()) as { secure_url: string };
  return data.secure_url;
}

/**
 * Validate uploaded image bytes, strip EXIF metadata, resize safely,
 * and upload to Cloudinary (or fall back to compact data URI if unconfigured).
 */
export async function saveValidatedImage(file: File, subdir = "items"): Promise<string> {
  const raw = Buffer.from(await file.arrayBuffer());
  if (raw.length > MAX_FILE_BYTES) {
    throw new ApiHttpError(400, "FILE_TOO_LARGE", `Image '${file.name}' exceeds the 5 MB limit.`);
  }
  if (file.type && !ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new ApiHttpError(400, "INVALID_FILE_TYPE", "Only JPG, PNG, and WebP images are allowed.");
  }

  let cleanBytes: Buffer;
  let ext = ".jpg";
  let mime = "image/jpeg";

  try {
    const instance = sharp(raw, { failOn: "error" });
    const meta = await instance.metadata();
    const w = meta.width || 0;
    const h = meta.height || 0;
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format) || w <= 0 || h <= 0) {
      throw new Error("Unsupported image format");
    }
    if (w * h > MAX_PIXELS) {
      throw new Error("Image resolution exceeds safe pixel limit");
    }

    // Re-encoding without keepExif() strips all EXIF/GPS metadata automatically
    const resized = instance
      .rotate()
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true });

    if (meta.format === "png" && meta.hasAlpha) {
      ext = ".png";
      mime = "image/png";
      cleanBytes = await resized.png({ compressionLevel: 8 }).toBuffer();
    } else {
      cleanBytes = await resized.jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    }
  } catch (err) {
    if (err instanceof ApiHttpError) throw err;
    throw new ApiHttpError(
      400,
      "CORRUPT_IMAGE",
      `Could not process image '${file.name}': invalid or corrupt file.`
    );
  }

  if (cloudinaryConfigured()) {
    try {
      const fname = `${crypto.randomUUID().replace(/-/g, "")}${ext}`;
      return await uploadBytesToCloudinary(cleanBytes, fname, mime, subdir || "items");
    } catch (err) {
      console.warn("[storage] Cloudinary upload failed, falling back to inline URI:", err);
    }
  }

  return `data:${mime};base64,${cleanBytes.toString("base64")}`;
}
