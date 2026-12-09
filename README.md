# lostnfound — Reunite AI

> **"Lost it. Found it. Reunited."**  
> A production-grade, **100% Next.js full-stack (Vercel-ready)**, multi-agent AI campus Lost & Found platform powered by **Google Gemini (`@google/genai`)**, **Neon Lakebase Postgres (`pg` + `@vercel/functions`)**, and **Cloudinary**.

---

## 1. Chosen Vertical

- **Vertical:** *Campus Life · Automation · Image Intelligence · Multi-Agent Collaboration*  
- **Problem Addressed:** Campus lost-and-found workflows are fragmented across unstructured chat groups, notice boards, and physical desks, resulting in low recovery rates, zero privacy protection on sensitive items (ID cards, wallets), and guesswork during ownership verification.  
- **Solution:** **Reunite AI** unifies intake, visual + OCR scanning, geospatial/temporal correlation, explainable matching, decoy-protected ownership verification, and QR/OTP Security Desk handover in a single cohesive platform.

---

## 2. Approach & Logic

Reunite AI is engineered around a strict **Hybrid AI + Deterministic Policy** boundary:

> **LLMs extract, visually compare, grade semantically, and explain in plain English. Deterministic TypeScript code calculates all signal scores, fusion weights, fraud risk scores, confidence tiers, and handover routing decisions.**

Why this architecture?
- **No black-box score hallucination:** Every match score can be traced mathematically back to 8 independent signals (`v1.0` config in `frontend/lib/server/ai/data/config.json`).
- **Prompt-injection safety:** All user-submitted descriptions, marks, and verification answers pass through XML tag sanitization (`sanitizeUntrustedText`) inside delimited `<report>`, `<untrusted_data>`, and `<answers>` blocks.
- **Privacy by design:** Every item is split at entity resolution into a sanitized `public_profile` (category, color, campus node, non-sensitive cover photo) and a server-restricted `hidden_profile` (brand, internal contents, scratches/stickers, serials/roll numbers).

---

## 3. How the Solution Works

### End-to-End Multi-Agent Pipeline (Live SSE Streaming)
When a user reports a Lost (`/lost/new`) or Found (`/found/new`) item, images are validated (`sharp` pixel-bomb guard `<= 36MP`, EXIF/GPS metadata stripped, resized `<= 1600px`) and uploaded to **Cloudinary**. The pipeline executes cleanly inside `frontend/lib/server/ai/pipeline.ts` and streams real-time stages over Server-Sent Events (`GET /api/reports/[id]/trace`):

```text
Report + Photos (up to 4 images -> EXIF-stripped -> Cloudinary)
   │
   ├─► [Stage 0] Fast-Path ID Card / Serial Lookup
   │
   ├─► [Parallel Extraction via Promise.all]
   │      ├── Agent 1: INTAKE (Fast) ──► category, brand, color, marks, contents, value_tier
   │      └── Agent 2: VISION describe (Pro/Fast) ──► visual features, OCR tokens, sensitive flag
   │
   ├─► Entity Resolution + Embeddings (`gemini-embedding-001`)
   │      └── Splits public_profile vs server-only hidden_profile; auto-hides ID/face photos
   │
   ├─► [Stage 1] Wide Retrieval ──► compatible category, timeline check, cosine rank (Top-20)
   │
   ├─► [Stage 2] 8-Signal Scoring + Parallel VISION compare (Top-6)
   │      └── Side-by-side image comparison across uploaded photo sets
   │
   ├─► [Stage 3] Deterministic Fusion & Tiering (Tier A >= 0.90 | Tier B >= 0.60 | Tier C < 0.60)
   │
   ├─► Agent 3: MATCHER (Top-3, Parallel) ──► Cite specific strengths & conflicts (<= 2 sentences)
   ├─► Agent 5: DECISION + Fraud Risk Engine ──► Policy state + auditable rationale
   └─► Agent 6: COORDINATOR ──► Privacy-safe alerts, handover instructions & pickup slots
          │
          ▼ (Owner Claims / Opens Match)
       Agent 4: VERIFICATION ──► 3 hidden-detail questions + 1 plausible decoy trap -> Semantic grading
```

### The Six Specialized Agents
| # | Agent | Model Tier | Strict Schema | Responsibility |
|---|---|---|---|---|
| 1 | **Intake** | `GEMINI_MODEL_FAST` | `INTAKE_SCHEMA` | Normalizes synonyms (`earbuds → earphones`), extracts marks/contents/identifiers, assigns `value_tier`. |
| 2 | **Vision** | `GEMINI_MODEL_PRO` | `VISION_DESCRIBE_SCHEMA` / `VISION_COMPARE_SCHEMA` | OCR + visual attribute extraction + sensitive photo detection (`id_card`, bank cards, faces) + pair-wise image matching. |
| 3 | **Matcher** | `GEMINI_MODEL_PRO` | `MATCHER_SCHEMA` | Translates pre-computed 8-signal numbers into honest user-facing explanations citing agreements and conflicts. |
| 4 | **Verification** | `PRO` (gen) / `FAST` (grade) | `VERIFICATION_*_SCHEMA` | Generates 3 hidden-detail questions + 1 decoy trap; grades answers semantically (`1.0 / 0.5 / 0.0`). |
| 5 | **Decision** | Code + `FAST` | `DECISION_SCHEMA` | Routes low/medium verified claims to QR/OTP handover and forces high-value or flagged claims to Security Desk review. |
| 6 | **Coordinator** | `GEMINI_MODEL_FAST` | `COORDINATOR_SCHEMA` | Drafts anonymized notifications & 3 campus Security Desk pickup slots without exposing personal contacts. |

### 8-Signal Deterministic Engine & Fusion Math
- **Signals (`config.json` weights):** Visual (`0.25`), Text/Semantic (`0.20`), OCR/Identifier (`0.15`), Campus Geo Dijkstra on `campus.json` (`0.12`, $\exp(-d/150)$), Temporal window (`0.10`, $\exp(-\Delta h/12)$), Historical hotspot Prior (`0.05`), plus reserved Registry (`0.08`) & Evidence (`0.05`) MVP slots.
- **Fusion:** Weights renormalize across available signals, boosted by signal agreement `raw × (0.85 + 0.15 × agreement)`, penalized for color (`-0.15`), brand (`-0.10`), or identifier (`-0.25`) conflicts, hard-rejected on impossible timelines/categories, fast-pathed (`>= 0.99`) on exact serial/ID matches, and scaled into UI confidence `final × (0.7 + 0.3 × coverage)`.
- **Zero-Downtime Fallback Chain:** `Neon AI Gateway` (if active) → `Direct Gemini API` (with automatic `GEMINI_MODEL_PRO → GEMINI_MODEL_FAST` cooldown fallback on HTTP 429) → `mockClient.ts` deterministic offline engine.

### Fraud Risk & Decoy Verification Gate
- **Risk rules (`frontend/lib/server/ai/engine/risk.ts`):** Evaluates claim velocity (`+0.25`), answer echo against public wording (`+0.25`), instant pasted answers `< 4s` (`+0.10`), `< 24h` new account claiming high-value items (`+0.20`), prior rejected claims (`+0.20`), and ID-name mismatch (`+0.30`). `risk > 0.60` forces human review.
- **Decoy trap:** Every verification challenge embeds 1 plausible feature the item does *not* have; affirming it immediately fails the attempt (3 max attempts before a 24h lock + Security Desk escalation).

---

## 4. Assumptions Made

Full details are documented in [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md). Key assumptions:
1. **Campus Topology:** Modeled around 12 representative campus nodes (`MAIN-GATE`, `SEC-DESK`, `LIBRARY`, `CANTEEN`, `LAB-BLK`, `HOSTEL`, `SPORTS`, etc.) with walking-meter edges in `frontend/lib/server/ai/data/campus.json`; easily customizable for any university.
2. **Privacy First Over Direct Chat:** Parties never see each other's phone number, email, or `hidden_profile`. All coordination flows through anonymized notifications and Security Desk handovers (QR + 6-digit OTP).
3. **High-Value Safeguard:** Laptops, phones, ID cards, and keys always route to Security Desk confirmation even after passing automated verification.
4. **Same-User Demo Support:** Retrieval permits matching a user's own Lost and Found test submissions while still isolating cross-account claims cleanly.
5. **100% Pure Next.js Full-Stack Architecture:** All UI pages, API routes (`frontend/app/api/**`), PostgreSQL access, Cloudinary uploads, and AI orchestration run natively in TypeScript inside Next.js App Router for zero-friction single-project deployment on **Vercel** against **Neon Postgres** (seeded via `npm run seed` / `frontend/scripts/seed.ts`).

---

## 5. Evaluation Criteria Alignment

| Criterion | Concrete Implementation & Proof |
|---|---|
| **Code Quality** | Strict TypeScript (`tsc --noEmit` 0 errors), ESLint (`0 errors, 0 warnings`), modular domain separation (`lib/server/{ai,db,security,storage,serializers}`), shared `matchHelpers.ts`, and Zod validation across every form & API route. |
| **Security** | `bcrypt` password hashing (`bcryptjs`), `HS256` JWTs with `jti`/`iat` claims in `httpOnly` `SameSite=Lax` cookies, CSRF `Origin` validation middleware, HTTP security headers (`nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store`), bounded sliding-window rate limiter, `sharp` decompression-bomb (`<= 36MP`) & EXIF-stripping pipeline, prompt-injection delimiter escaping, strict server-side hidden-profile & decoy-answer redaction, and append-only `audit_logs`. |
| **Efficiency** | Pooled Neon Postgres (`pg` + `@vercel/functions` `attachDatabasePool` with keepAlive & transient retry), SQL `COUNT(*)` + `LIMIT`/`OFFSET` pagination, batch `getBestConfidenceMap` eliminating N+1 queries, memoized campus Dijkstra distances, content-hash AI response cache, `≤ 1280px` Gemini image downscaling, concurrency semaphore (`max 3`), and parallel `Promise.all` Vision Compare + Matcher execution. |
| **Testing** | Automated TypeScript unit & security suite (`npm test` in `frontend/tests/server-engine.test.ts`), full 11-step Playwright Chrome end-to-end verification (`npm run test:e2e` / `scripts/e2e-verify.mjs`), Next.js `tsc --noEmit` + `eslint` + `next build`, and GitHub Actions CI workflow (`.github/workflows/ci.yml`). |
| **Accessibility** | Skip-to-main-content keyboard link, semantic landmarks (`<nav>`, `<main id="main-content">`, `role="tablist"`/`role="tab"`), `aria-live="polite"` on the live AI AgentTimeline, `prefers-reduced-motion` handling in both Three.js WebGL scenes and `MotionConfig reducedMotion="user"`, explicit `aria-label`/`aria-pressed` attributes, `<label htmlFor>` pairings, and WCAG contrast tokens. |
| **Problem Statement Alignment** | Covers 100% of the PromptWars brief: image + OCR intelligence, text/location/time matching, auto-detection, decoy-protected ownership Q&A, real-time notifications, multi-agent coordination, and Security Desk recovery confirmation, presented with a cohesive 3D Honeybee home (`/`), 3D Champagne Silk gallery catalogs (`/lost`, `/found`), and Champagne Silk Intake Studios (`/lost/new`, `/found/new`). |

---

## 6. Quick Start & Vercel Deployment

### Local Development
1. Copy `.env.example` to `.env` (or configure Neon `DATABASE_URL`, `CLOUDINARY_*`, and `GEMINI_API_KEY`; leave `LOST_AND_FOUND_MOCK=true` for offline mock mode).
2. Install dependencies & run:
```bash
npm install
cd frontend && npm install
npm run dev
```
3. Run tests, typecheck, lint, and production build:
```bash
cd frontend
npm test
npm run typecheck
npm run lint
npm run build
```

### Deploy on Vercel (1-Click Full Stack)
- Set **Root Directory** to `frontend` in Vercel Project Settings and leave **Install / Build / Output** overrides off (`frontend/vercel.json` configures `npm install`, `npm run build`, `.next` automatically; or deploy from the repo root with root `vercel.json`).
- Add Environment Variables in Vercel: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `SECRET_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL_FAST`, `GEMINI_MODEL_PRO`, `GEMINI_EMBED_MODEL`, `LOST_AND_FOUND_MOCK`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER`, `COOKIE_SECURE=true`.
- Seeded demo accounts (in Neon Postgres):
  - **Admin / Security Desk:** `admin@reunite.local` / `Admin@12345`
  - **Student:** `aarav@aurora.edu` / `User@12345`

---

## Documentation
- [System Architecture](docs/ARCHITECTURE.md)
- [Engineering Assumptions](docs/ASSUMPTIONS.md)
- [Live Demo Script](docs/DEMO_SCRIPT.md)
