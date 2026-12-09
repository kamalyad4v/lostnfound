# Reunite AI — Architecture & Engineering Details

## 1. System Overview
Reunite AI is a full-stack **Next.js App Router** (TypeScript) platform following a **hybrid AI + deterministic code** architecture:
- **LLMs extract, compare, and explain** using schema-validated JSON (`@google/genai` with `GEMINI_MODEL_FAST`, `GEMINI_MODEL_PRO`, `GEMINI_EMBED_MODEL`).
- **Deterministic TypeScript calculates** retrieval filters, 8 independent signals, weighted fusion, fraud risk scores, confidence tiers, and handover routing.
- **Persistence & Media:** Neon Lakebase Postgres (`pg` + `@vercel/functions` `attachDatabasePool`) stores relational tables (`users`, `items`, `matches`, `verifications`, `handovers`, `notifications`, `audit_logs`, `rate_limits`, `ai_cache`), while images are EXIF-stripped and decompression-guarded via `sharp` before signed upload to Cloudinary.
- **Offline Mock Fallback:** Setting `LOST_AND_FOUND_MOCK=true` (or omitting `GEMINI_API_KEY`) activates `frontend/lib/server/ai/mockClient.ts` so every pipeline trace, match, verification challenge, and handover runs deterministically offline.

## 2. Six-Agent Catalog

| # | Agent | Model Tier | Strict Schema | Responsibility |
|---|---|---|---|---|
| 1 | **Intake** | `GEMINI_MODEL_FAST` | `INTAKE_SCHEMA` | Normalizes synonyms (`earbuds → earphones`), extracts marks/contents/identifiers, assigns `value_tier`. |
| 2 | **Vision** | `GEMINI_MODEL_PRO` (fallback to Fast on 429) | `VISION_DESCRIBE_SCHEMA` / `VISION_COMPARE_SCHEMA` | OCR + visual attribute extraction + sensitive photo detection (`id_card`, bank cards, faces) + pair-wise image matching. |
| 3 | **Matcher** | `GEMINI_MODEL_PRO` | `MATCHER_SCHEMA` | Converts pre-computed signal vectors into plain-English explanations citing strengths and conflicts (`<= 2` sentences). |
| 4 | **Verification** | `PRO` (gen) / `FAST` (grade) | `VERIFICATION_*_SCHEMA` | Generates 3 hidden-detail questions + 1 decoy trap; grades answers semantically (`1.0 / 0.5 / 0.0`). |
| 5 | **Decision** | Code + `FAST` | `DECISION_SCHEMA` | Routes low/medium verified claims to QR/OTP handover and routes high-value or flagged claims to Security Desk review. |
| 6 | **Coordinator** | `GEMINI_MODEL_FAST` | `COORDINATOR_SCHEMA` | Drafts anonymized notifications and 3 Security Desk pickup slots without exposing personal contact info. |

## 3. Deterministic Matching & Risk Engine
- **8-Signal Scoring (`frontend/lib/server/ai/data/config.json`):**
  - Visual (`0.25`): image embeddings + parallel `vision.compare` on Top-6 candidates
  - Text/Semantic (`0.20`): normalized embedding cosine + attribute overlap
  - OCR/Identifier (`0.15`): exact/fuzzy serial, roll number, or name match
  - Geo (`0.12`): memoized Dijkstra walking distance on `campus.json` ($\exp(-d/150)$)
  - Temporal (`0.10`): hard reject if found before lost window starts; $\exp(-\Delta h/12)$
  - Prior (`0.05`): smoothed campus category-by-location historical priors
  - Registry (`0.08`) & Evidence (`0.05`): reserved slots (`available=false` in MVP)
- **Fusion (`fusion.ts`):** Renormalizes weights over available signals, applies agreement boost `raw * (0.85 + 0.15 * agreement)`, subtracts color (`-0.15`), brand (`-0.10`), or identifier (`-0.25`) penalties, fast-paths exact serial/ID matches (`>= 0.99`), and assigns tiers (`Tier A >= 0.90`, `Tier B >= 0.60`, `Tier C < 0.60`).
- **Fraud Risk (`risk.ts`):** Evaluates claim velocity (`+0.25`), echo of public wording (`+0.25`), instant pasted answers `< 4s` (`+0.10`), `< 24h` new account claiming high-value items (`+0.20`), prior failed claims (`+0.20`), and ID-name mismatch (`+0.30`). Scores `> 0.60` require human Security Desk review.

## 4. Pipeline & Verification Execution
1. **Ingest (`POST /api/items`)**: Validates up to 4 images (`<= 5 MB`, `<= 36 MP`), strips EXIF metadata via `sharp`, uploads to Cloudinary, inserts `status="processing"`, and schedules `executePipelineForItem` via Next.js `after()`.
2. **Live SSE (`GET /api/reports/[id]/trace`)**: Enforces owner/admin authentication, replays buffered events, strips `hidden_profile`/`identifiers`, and awaits completion within the open stream (`maxDuration = 60`).
3. **Verification & Handover**: 3 attempts before a 24h lock (`escalated`). On approval, `createOrGetHandover` generates a 6-digit OTP and QR token stored strictly as `HMAC-SHA256` hashes (`otp_hash`, `qr_token_hash`) with 24h expiry, 5-attempt OTP lockout, and atomic single-use redemption (`used_at`).

## 5. Efficiency & Bundle Engineering
- **Database Indexes:** Composite and single-column indexes on `items(type, status, category)`, `items(category)`, `items(status)`, `items(created_at DESC)`, foreign keys on `matches`, `verifications`, `notifications`, `handovers(otp_hash)`, and `handovers(qr_token_hash)`.
- **Shared AI Cache & Rate Limiting:** Cross-instance caching via Postgres `ai_cache` table and distributed sliding-window rate limits via Postgres `rate_limits`.
- **3D Code Splitting:** Three.js (`0.160.0`) WebGL scenes (`BeeHome` on `/`, `SilkGalleryCatalog` on `/lost` and `/found`) are loaded via `next/dynamic` (`ssr: false`) and automatically skipped when `prefers-reduced-motion` is active or low-power device heuristics (`hardwareConcurrency <= 2` / `deviceMemory <= 2`) apply.
- **Bundle Budget (`@next/bundle-analyzer` & `.next/static/chunks/`):** Three.js is dynamically split via `next/dynamic` (`ssr: false`) out of SSR entrypoints; largest lazy-loaded static client chunk is `499 KB` (`399.1 KB` Three/vendor chunk, `80.1 KB` CSS bundle across the full Next.js 16 build).
