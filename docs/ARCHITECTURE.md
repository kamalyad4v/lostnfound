# Reunite AI – System Architecture (100% Next.js Full Stack)

## 1. High-Level Overview
Reunite AI is built as a unified **Next.js 16 App Router** full-stack TypeScript application following a **hybrid AI + deterministic code** architecture:
- **LLMs extract, compare, and explain** via strict JSON schemas (`@google/genai` SDK with `GEMINI_MODEL_FAST`, `GEMINI_MODEL_PRO`, `GEMINI_EMBED_MODEL`).
- **Deterministic TypeScript code calculates** all retrieval filters, 8 signal scores, fusion weights, fraud risk scores, confidence tiers, and policy routing.
- **Neon Lakebase Postgres & Cloudinary:** Pooled serverless connections via `pg` + `@vercel/functions` (`attachDatabasePool`) store structured tables (`users`, `items`, `matches`, `verifications`, `handovers`, `notifications`, `audit_logs`), while images are EXIF-stripped with `sharp` and persisted in Cloudinary.
- **Offline Mock Mode:** When `LOST_AND_FOUND_MOCK=true` or API keys are unavailable, `frontend/lib/server/ai/mockClient.ts` provides a deterministic offline fallback so every multi-agent trace, matching flow, verification challenge, and handover still works cleanly.

## 2. Six-Agent Catalog
| Agent | Model Tier | Responsibility |
|---|---|---|
| **Intake** | Fast (`GEMINI_MODEL_FAST`) | Normalizes free text & synonyms (`earbuds = earphones`), extracts attributes & `value_tier`. |
| **Vision** | Pro (`GEMINI_MODEL_PRO`, auto-fallback to Fast on 429) | `describe`: extracts visual attributes, OCR identifiers, `sensitive` flag. `compare`: Top-6 visual item matching. |
| **Matcher** | Pro (`GEMINI_MODEL_PRO`) | Writes a concise <=2 sentence explanation citing agreeing & conflicting signals. |
| **Verification** | Pro (gen) / Fast (grade) | Generates 3 hidden-profile questions + 1 decoy trap; grades answers semantically. |
| **Decision** | Policy Code + Fast | Applies Tier A/B/C, `risk > 0.60`, and high-value Security Desk routing rules + audit rationale. |
| **Coordinator** | Fast (`GEMINI_MODEL_FAST`) | Drafts privacy-safe owner/finder messages, handover instructions, and 3 pickup slots. |

## 3. Pipeline Orchestration & Vercel-Safe Live SSE Trace
1. **Ingest (`POST /api/items`)**: Validates up to 4 JPG/PNG/WebP uploads (<= 5 MB, <= 36MP decompression guard), strips EXIF via `sharp`, uploads to Cloudinary, saves item with `status="processing"`, and schedules `executePipelineForItem` via Next.js `after()`.
2. **Parallel Extraction (`Promise.all`)**: Runs `intake` and `vision.describe` concurrently.
3. **Entity Resolution**: Splits attributes into `public_profile` vs restricted `hidden_profile`; computes text & image embeddings.
4. **Stage-1 Retrieval**: Hard filters (opposite type, compatible category, `found_at >= time_from`) + cosine similarity -> **Top-20**.
5. **Stage-2 Signals**: Visual (`0.25`), Text (`0.20`), OCR/ID (`0.15`), Geo via memoized Dijkstra on `campus.json` (`0.12`), Temporal (`0.10`), Registry (`0.08`, N/A), Evidence (`0.05`, N/A), Prior (`0.05`). Top-6 with photos run `vision.compare` concurrently via `Promise.all`.
6. **Fusion (`fusion.ts`)**: Renormalizes weights over available signals, boosts by agreement `0.85 + 0.15 * agreement`, applies conflict penalties, fast-paths exact identifiers (`>= 0.99`), computes `confidence = final * (0.7 + 0.3 * coverage)`.
7. **Live Streaming (`GET /api/reports/[id]/trace`)**: Replays buffered SSE events or executes/attaches to the running pipeline inside the open SSE stream (`maxDuration = 60`), making it 100% compatible with both local Node dev and Vercel Serverless Functions.
8. **Verification & Handover**: Adaptive questioning (3 attempts max, 24h lock + Security Desk escalation at 0) -> QR token + 6-digit OTP -> dual/admin confirmation -> `closed`.

## 4. Security & Privacy Controls
- Passwords hashed with `bcrypt` (`bcryptjs`); HS256 JWT tokens with `jti` + `iat` stored in `httpOnly`, `SameSite=Lax` cookies (`jose`).
- CSRF `Origin` validation on mutating `/api/*` requests, bounded in-memory sliding-window rate limiter, and strict HTTP security headers (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store`).
- Found item `hidden_profile`, `identifiers`, `brand`, and `location_text` are stripped from all public payloads; verification `expected_answer` values never leave the server.
- All state changes and AI decisions append to `audit_logs`.
