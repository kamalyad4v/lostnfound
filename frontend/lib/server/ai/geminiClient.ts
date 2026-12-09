import crypto from "node:crypto";
import { GoogleGenAI, type Part, type Schema } from "@google/genai";
import sharp from "sharp";
import { getServerConfig } from "../config";
import { dbQuery, dbQueryOne } from "../db";
import { mockEmbedText } from "./mockClient";

class GeminiClientWrapper {
  private cache = new Map<string, unknown>();
  private activeCalls = 0;
  private waitQueue: Array<() => void> = [];
  private gatewayBlockedUntil = 0;
  private proBlockedUntil = 0;
  lastUsedMock = false;
  lastProvider = "uninitialized";

  private async getSharedCache<T>(key: string): Promise<T | null> {
    if (this.cache.has(key)) return this.cache.get(key) as T;
    const cfg = getServerConfig();
    if (cfg.TESTING || (!cfg.DATABASE_URL && !cfg.DATABASE_URL_UNPOOLED)) return null;
    try {
      const row = await dbQueryOne<{ value: T }>(
        "SELECT value FROM ai_cache WHERE cache_key = $1",
        [key]
      );
      if (row?.value !== undefined) {
        this.cache.set(key, row.value);
        return row.value;
      }
    } catch {
      // Cache lookup failure should not block inference
    }
    return null;
  }

  private async setSharedCache(key: string, val: unknown): Promise<void> {
    this.cache.set(key, val);
    const cfg = getServerConfig();
    if (cfg.TESTING || (!cfg.DATABASE_URL && !cfg.DATABASE_URL_UNPOOLED)) return;
    try {
      await dbQuery(
        `INSERT INTO ai_cache (cache_key, value, created_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (cache_key) DO UPDATE SET value = EXCLUDED.value, created_at = NOW()`,
        [key, JSON.stringify(val)]
      );
    } catch {
      // Ignore cache write failures cleanly
    }
  }

  private async withSemaphore<T>(fn: () => Promise<T>): Promise<T> {
    if (this.activeCalls >= 3) {
      await new Promise<void>((resolve) => this.waitQueue.push(resolve));
    }
    this.activeCalls++;
    try {
      return await fn();
    } finally {
      this.activeCalls--;
      const next = this.waitQueue.shift();
      if (next) next();
    }
  }

  private hashKey(namespace: string, payload: unknown): string {
    const raw = JSON.stringify(payload);
    return `${namespace}:${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 24)}`;
  }

  async checkNeonGatewayStatus(): Promise<Record<string, unknown>> {
    const cfg = getServerConfig();
    if (!cfg.NEON_AI_GATEWAY_BASE_URL || !cfg.NEON_AI_GATEWAY_TOKEN) {
      return { configured: false, reachable: false, enabled_models: 0 };
    }
    try {
      const url = `${cfg.NEON_AI_GATEWAY_BASE_URL.replace(/\/$/, "")}/v1/models`;
      const resp = await fetch(url, {
        headers: { Authorization: `Bearer ${cfg.NEON_AI_GATEWAY_TOKEN}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) {
        return { configured: true, reachable: true, status_code: resp.status, enabled_models: 0 };
      }
      const data = (await resp.json()) as { data?: Array<{ enabled?: boolean; unavailable_reason?: string }> };
      const models = data.data || [];
      const enabled = models.filter((m) => m.enabled);
      return {
        configured: true,
        reachable: true,
        status_code: resp.status,
        total_models: models.length,
        enabled_models: enabled.length,
        unavailable_reason: enabled.length === 0 ? models[0]?.unavailable_reason || "disabled" : null,
      };
    } catch (err) {
      return { configured: true, reachable: false, error: String(err).slice(0, 140) };
    }
  }

  private async loadResizedImageParts(paths: string[]): Promise<Part[]> {
    const parts: Part[] = [];
    for (const src of paths.slice(0, 2)) {
      try {
        let raw: Buffer | null = null;
        if (src.startsWith("http://") || src.startsWith("https://")) {
          const resp = await fetch(src, { signal: AbortSignal.timeout(8000) });
          if (resp.ok) raw = Buffer.from(await resp.arrayBuffer());
        } else if (src.startsWith("data:image/")) {
          const b64 = src.split(",")[1];
          if (b64) raw = Buffer.from(b64, "base64");
        }
        if (!raw) continue;

        const clean = await sharp(raw)
          .rotate()
          .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 82 })
          .toBuffer();

        parts.push({
          inlineData: {
            data: clean.toString("base64"),
            mimeType: "image/jpeg",
          },
        });
      } catch {
        continue;
      }
    }
    return parts;
  }

  async generateStructured<T>(params: {
    namespace: string;
    modelTier: "fast" | "pro";
    systemPrompt: string;
    userPrompt: string;
    schema: Schema;
    fallbackFn: () => T | Promise<T>;
    photoPaths?: string[];
    labeledPhotos?: Array<[string, string[]]>;
  }): Promise<T> {
    const cfg = getServerConfig();
    const key = this.hashKey(params.namespace, {
      tier: params.modelTier,
      userPrompt: params.userPrompt,
      photos: params.photoPaths || [],
      labeled: params.labeledPhotos || [],
      mock: cfg.mockMode,
    });
    const hit = await this.getSharedCache<T>(key);
    if (hit !== null) {
      return hit;
    }

    if (cfg.mockMode) {
      this.lastUsedMock = true;
      this.lastProvider = "mock";
      const res = await params.fallbackFn();
      await this.setSharedCache(key, res);
      return res;
    }

    const contentsParts: Array<string | Part> = [params.userPrompt];
    if (params.labeledPhotos) {
      for (const [label, paths] of params.labeledPhotos) {
        const imgs = await this.loadResizedImageParts(paths);
        if (imgs.length > 0) {
          contentsParts.push(label, ...imgs);
        }
      }
    } else if (params.photoPaths && params.photoPaths.length > 0) {
      const imgs = await this.loadResizedImageParts(params.photoPaths);
      contentsParts.push(...imgs);
    }

    const candidateModels: string[] = [];
    if (params.modelTier === "pro" && Date.now() >= this.proBlockedUntil) {
      candidateModels.push(cfg.GEMINI_MODEL_PRO);
    }
    if (!candidateModels.includes(cfg.GEMINI_MODEL_FAST)) {
      candidateModels.push(cfg.GEMINI_MODEL_FAST);
    }

    const clients: Array<{ name: string; client: GoogleGenAI }> = [];
    if (cfg.NEON_AI_GATEWAY_BASE_URL && cfg.NEON_AI_GATEWAY_TOKEN && Date.now() >= this.gatewayBlockedUntil) {
      clients.push({
        name: "neon_ai_gateway",
        client: new GoogleGenAI({
          apiKey: cfg.NEON_AI_GATEWAY_TOKEN,
          httpOptions: {
            baseUrl: `${cfg.NEON_AI_GATEWAY_BASE_URL.replace(/\/$/, "")}/google-genai`,
          },
        }),
      });
    }
    if (cfg.GEMINI_API_KEY) {
      clients.push({
        name: "gemini_direct",
        client: new GoogleGenAI({ apiKey: cfg.GEMINI_API_KEY }),
      });
    }

    return this.withSemaphore(async () => {
      for (const { name, client } of clients) {
        for (const modelId of candidateModels) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const response = await Promise.race([
                client.models.generateContent({
                  model: modelId,
                  contents: contentsParts,
                  config: {
                    systemInstruction: params.systemPrompt,
                    responseMimeType: "application/json",
                    responseSchema: params.schema,
                    temperature: 0.1,
                  },
                }),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error("Gemini request timed out")), 25_000)
                ),
              ]);
              const text = (response.text || "").trim();
              const parsed = JSON.parse(text) as T;
              this.lastUsedMock = false;
              this.lastProvider = name;
              await this.setSharedCache(key, parsed);
              return parsed;
            } catch (err) {
              const msg = String(err).toLowerCase();
              if (name === "neon_ai_gateway" && (msg.includes("403") || msg.includes("paid_plan_required"))) {
                this.gatewayBlockedUntil = Date.now() + 60_000;
                break;
              }
              if (modelId === cfg.GEMINI_MODEL_PRO && (msg.includes("429") || msg.includes("resource_exhausted") || msg.includes("404"))) {
                this.proBlockedUntil = Date.now() + 300_000;
                break;
              }
              if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
            }
          }
          if (name === "neon_ai_gateway" && Date.now() < this.gatewayBlockedUntil) break;
        }
      }

      this.lastUsedMock = true;
      this.lastProvider = "mock";
      const res = await params.fallbackFn();
      this.cache.set(key, res);
      return res;
    });
  }

  async embedText(text: string): Promise<number[]> {
    const cfg = getServerConfig();
    const key = this.hashKey("embed_text", { text, mock: cfg.mockMode });
    if (this.cache.has(key)) return this.cache.get(key) as number[];

    if (cfg.mockMode || !cfg.GEMINI_API_KEY) {
      const vec = mockEmbedText(text);
      this.cache.set(key, vec);
      return vec;
    }

    try {
      const ai = new GoogleGenAI({ apiKey: cfg.GEMINI_API_KEY });
      const res = await ai.models.embedContent({
        model: cfg.GEMINI_EMBED_MODEL,
        contents: text,
        config: { outputDimensionality: 128 },
      });
      const vals = res.embeddings?.[0]?.values;
      if (Array.isArray(vals) && vals.length > 0) {
        const vec = vals.map(Number);
        this.cache.set(key, vec);
        return vec;
      }
    } catch {
      // Fallback smoothly to deterministic BoW vector
    }

    const fallback = mockEmbedText(text);
    this.cache.set(key, fallback);
    return fallback;
  }
}

export const geminiClient = new GeminiClientWrapper();
