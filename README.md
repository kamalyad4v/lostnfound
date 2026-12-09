# lostnfound

**Reunite AI** — *"Lost it. Found it. Reunited."*

An AI-powered, multi-agent campus **Lost & Found** platform built for **PromptWars (NIAT × Aurora University)**. Reunite AI analyzes item photos, unstructured descriptions, OCR-extracted text, campus walking topology, timestamps, and historical category-location priors through a **6-agent orchestration pipeline + deterministic multi-signal fusion engine**, then verifies true ownership using adaptive hidden-detail questions and decoy traps before scheduling a QR + OTP handover.

---

## Why AI Is at the Core (And How It Works Safely)

Most lost-and-found tools fail because they rely on manual scrolling or brittle keyword search. Reunite AI solves both **recall** (matching messy human descriptions with real photos) and **trust** (making sure an item isn't handed to an opportunist) using a strict architectural boundary:

> **LLMs extract, compare, verify semantically, and explain. Deterministic Python code calculates all scores, weights, risk rules, tiers, and routing decisions.**

This hybrid design keeps matching **explainable, reproducible, prompt-injection-resistant, and impossible to hallucinate into a false handover approval**.

---

## Multi-Agent AI Architecture (`google-genai` SDK)

Every newly submitted Lost or Found report runs asynchronously through a live **Server-Sent Events (`GET /api/reports/{id}/trace`)** pipeline orchestrated in [`backend/app/ai/pipeline.py`](backend/app/ai/pipeline.py). Each stage emits real-time progress events (`agent.started`, `agent.progress`, `agent.completed`, `pipeline.completed`) to the UI.

```text
Report + Photos (up to 4 images, EXIF-stripped -> Cloudinary)
   │
   ├─► [Stage 0] Fast-Path Check (exact serial / IMEI / ID / roll number match)
   │
   ├─► [Parallel Extraction via asyncio.gather]
   │      ├── Agent 1: INTAKE (Gemini Fast) ──► category, brand, color, marks, contents, value_tier
   │      └── Agent 2: VISION describe (Gemini Pro/Fast) ──► visual features, OCR text, IDs, sensitive flag
   │
   ├─► Entity Resolution (Code)
   │      ├── Splits attributes into public_profile (safe to list) vs hidden_profile (server-only)
   │      └── Generates text & image embeddings (gemini-embedding-001)
   │
   ├─► [Stage 1] Wide Retrieval (Code)
   │      └── Hard filters (opposite type, compatible category, found_at >= time_from) -> Top-20
   │
   ├─► [Stage 2] 8-Signal Scoring + Agent 2: VISION compare (Top-6)
   │      └── Visual pair-wise comparison across both photo sets (same_item_likelihood 0..1)
   │
   ├─► [Stage 3] Deterministic Fusion & Tiering (Code)
   │      └── Weighted fusion + agreement boost + conflict penalties -> Tier A / B / C
   │
   ├─► Agent 3: MATCHER (Top-3) ──► Plain-English strengths, conflicts & summary
   ├─► Agent 5: DECISION + Risk Engine ──► Policy route + human-readable audit rationale
   └─► Agent 6: COORDINATOR ──► Privacy-safe notifications, handover instructions & pickup slots
          │
          ▼ (On Claim)
       Agent 4: VERIFICATION ──► 3 hidden-detail questions + 1 decoy trap -> Semantic grading
```

### The Six Specialized AI Agents

All agents enforce **Pydantic v2 structured JSON schemas** (`response_mime_type="application/json"`, `response_schema=...`) with two malformed-JSON repair retries (`prompts.py` + `gemini_client.py`). User-supplied text and OCR strings are wrapped in `<untrusted_data>` delimiters and prompts explicitly forbid following instructions inside report text.

| # | Agent | Model Tier | Strict Schema | Responsibility |
|---|---|---|---|---|
| 1 | **Intake Agent** | Fast (`GEMINI_MODEL_FAST`) | `IntakeOutput` | Normalizes synonyms (`earbuds → earphones`, `specs → glasses`), separates public facts from hidden clues, extracts identifiers (`serial`, `imei`, `id_no`, `name`), assigns `value_tier` (`low`/`medium`/`high`). |
| 2 | **Vision Agent** | Pro (`GEMINI_MODEL_PRO`) | `VisionDescribeOutput` / `VisionCompareOutput` | **`describe` mode:** Extracts visible brand, material, wear/stickers, performs OCR on printed/engraved text, and sets `sensitive=true` if an ID card, bank card, or face appears (auto-hiding the photo publicly). **`compare` mode:** Side-by-side multi-image comparison across Top-6 candidates to distinguish identical items from generic lookalikes. |
| 3 | **Matcher Agent** | Pro (`GEMINI_MODEL_PRO`) | `MatcherOutput` | Never computes numbers; reads the code-computed 8-signal breakdown and writes an honest ≤2 sentence explanation citing specific agreements and conflicts. |
| 4 | **Verification Agent** | Pro (gen) / Fast (grade) | `VerificationGenerateOutput` / `VerificationGradeOutput` | Generates **3 ownership questions** strictly from `hidden_profile` (never leaking answers or public hints) plus **1 plausible decoy question** about a detail the item does *not* have. Grades answers semantically (spelling & paraphrase tolerant: `1.0`, `0.5`, `0.0`). |
| 5 | **Decision Agent** | Policy Engine + Fast | `DecisionRationaleOutput` | Applies deterministic routing policy (Tier A/B/C, `value_tier=high`, fraud `risk > 0.60`) and logs an auditable rationale to `audit_logs`. |
| 6 | **Coordinator Agent** | Fast (`GEMINI_MODEL_FAST`) | `CoordinatorOutput` | Generates anonymized owner/finder alerts, handover instructions, and 3 Security Desk pickup slots without exposing private profiles or contact info. |

---

## Deterministic Multi-Signal Matching Engine

Defined in [`backend/app/ai/engine/signals.py`](backend/app/ai/engine/signals.py), [`fusion.py`](backend/app/ai/engine/fusion.py), [`geo.py`](backend/app/ai/engine/geo.py), [`risk.py`](backend/app/ai/engine/risk.py), and [`config.json`](backend/app/ai/config.json):

### 1. Eight Independent Signals
| Signal | Weight | Computation |
|---|---|---|
| **Visual** | `0.25` | `Vision.compare` `same_item_likelihood` for Top-6 candidates (or image-embedding cosine fallback). `null` if either item lacks photos. |
| **Text / Semantic** | `0.20` | `0.5 × cosine(gemini-embedding-001)` + `0.5 × fuzzy attribute match` (category, color groups, brand, material, marks via `rapidfuzz`). |
| **OCR / Identifier** | `0.15` | Exact serial/IMEI/roll-no match (`1.0`), fuzzy ratio ≥ 0.85, or `0.0` + contradiction penalty if both present and mismatched. |
| **Geo (Campus Graph)** | `0.12` | Shortest walking distance $d$ (meters) computed via **Dijkstra** over `campus.json` nodes/edges: $\exp(-d / 150)$. |
| **Temporal** | `0.10` | Hard reject if `found_at < time_from`. Otherwise $\exp(-\Delta h / 12)$ where $\Delta h = \max(0, \text{found\_at} - \text{time\_to})$. |
| **Prior** | `0.05` | Historical smoothed probability $P(\text{category} \mid \text{campus\_location})$. |
| **Registry / Tag** | `0.08` | Reserved MVP slot (`available=false`; excluded cleanly from weight denominator). |
| **Evidence** | `0.05` | Reserved MVP slot (`available=false`; excluded cleanly from weight denominator). |

### 2. Signal Fusion & Confidence Math (`v1.0`)
- Weights renormalize dynamically across `available` signals only (`raw = Σ(w_i · s_i) / Σ(w_i)`).
- **Agreement boost:** `agreement = (# available signals ≥ 0.60) / len(available)`, scaling `final = raw × (0.85 + 0.15 × agreement)`.
- **Contradiction penalties:** Color conflict (`-0.15`), brand conflict (`-0.10`), identifier mismatch (`-0.25`).
- **Hard rejections & Fast-path:** Incompatible categories or impossible timeline (`found < lost`) immediately reject (`0.0`). Exact serial/ID/roll-number matches jump to `final ≥ 0.99`.
- **UI Confidence & Tiers:** `confidence = final × (0.7 + 0.3 × coverage)`.
  - **Tier A (High):** `final ≥ 0.90`
  - **Tier B (Medium):** `0.60 ≤ final < 0.90`
  - **Tier C (Low):** `final < 0.60` (kept on continuous watch-list for future matching)

### 3. Fraud Risk Scoring & Decoy Ownership Gate
Before approving any handover, `risk.py` computes a deterministic `0..1` risk score from:
- High claim velocity (`≥ 3` verification attempts in 1 hour: `+0.25`)
- Claimant answers echoing public listing tokens (`≥ 70%` token overlap: `+0.25`)
- Suspiciously fast copy-pasted submission (`< 4s`: `+0.10`)
- Account younger than 24h claiming a `high`-value item (`+0.20`)
- Prior failed/escalated verification attempts (`+0.20`)
- Account name mismatching printed/OCR name on item (`+0.30`)

**Routing Rules:**
- **Pass (`trust ≥ 0.75` and decoy passed):** Low/medium-value items with `risk ≤ 0.60` auto-approve to QR + 6-digit OTP handover; `high`-value items (`laptop`, `phone`, `id_card`, `keys`) or `risk > 0.60` route to Security Desk human review (`/admin`).
- **Borderline (`0.50 ≤ trust < 0.75`):** Escalated to Security Desk review.
- **Decoy failure or wrong answers:** Decrements 3 max attempts; 0 remaining triggers a 24-hour lockout + escalation.

### 4. Multi-Tier AI Resilience (Zero-Downtime Demo Guarantee)
In [`backend/app/ai/gemini_client.py`](backend/app/ai/gemini_client.py):
1. **Neon AI Gateway** (optional OpenAI/Gemini routing) is tried first when configured, with automatic 60s cooldown if billing/quota isn't enabled.
2. **Direct Google Gemini API (`google-genai`)** runs with image downscaling (`≤ 1280px`), `asyncio.Semaphore(3)` concurrency cap, 25s timeouts, content-hash caching, and automatic **Pro → Fast model fallback** if `GEMINI_MODEL_PRO` hits `429 RESOURCE_EXHAUSTED` or `404`.
3. **Deterministic Offline Mock Engine (`mock_client.py`)** automatically takes over if `LOST_AND_FOUND_MOCK=true` or all API keys fail—using keyword/brand/regex extractors, Pillow pixel-histogram image vectors, hashed BoW embeddings, and heuristic vision comparison so every flow works offline.

---

## Key Features & Platform Stack

- **Frontend:** Next.js 16 (App Router) · TypeScript · Tailwind CSS · `shadcn/ui` patterns · Framer Motion · TanStack Query · `react-hook-form` + `zod` · Recharts (`SignalRadar`) · `next-themes` (Light/Dark) · `sonner`
- **Backend:** Python 3.11+ · FastAPI · Pydantic v2 · SQLAlchemy 2.0 · Neon Lakebase Postgres (with local SQLite fallback) · `rapidfuzz` · `numpy` · `python-jose` (httpOnly JWT) · `passlib[bcrypt]`
- **Media Storage:** **Cloudinary** (`CLOUDINARY_CLOUD_NAME` / signed API upload with EXIF stripping via Pillow and automatic local `/uploads` fallback)
- **Database:** **Neon Lakebase Postgres** (`DATABASE_URL` pooled runtime + `DATABASE_URL_UNPOOLED` DDL engine) or zero-setup SQLite for local offline runs
- **Continuous Matching:** Whenever a new Lost or Found item is created (or `POST /api/admin/rematch` triggers), it matches against all open opposite-type reports—even same-user test pairs—and sends in-app notifications (`NotificationBell`) + `.txt` email stubs in `backend/outbox/`.

---

## Repository Structure

```text
lostnfound/
├─ README.md
├─ .env.example
├─ package.json                   # Root scripts: dev, seed, test, test:e2e
├─ neon.ts                        # Neon service provisioning manifest (Postgres + AI Gateway)
├─ docs/
│  ├─ ARCHITECTURE.md
│  ├─ ASSUMPTIONS.md
│  └─ DEMO_SCRIPT.md
├─ frontend/                      # Next.js App Router UI
│  ├─ app/
│  │  ├─ page.tsx                 # Home (Nav, Hero AI scan, About pipeline, Why Choose Us, Auth)
│  │  ├─ lost/, found/            # Public Lost & Found listings + item detail w/ campus map
│  │  ├─ lost/new/, found/new/    # 4-step zod-validated wizards + Cloudinary photo upload
│  │  ├─ reports/[id]/            # Live SSE AgentTimeline + Item Profile + Top matches
│  │  ├─ matches/[id]/            # SignalRadar, AI explanation, Verification & QR/OTP Handover
│  │  ├─ profile/, admin/         # My Items, Notifications, Settings, Security Desk review queue
│  └─ components/                 # ai/, forms/, home/, items/, layout/, ui/
└─ backend/                       # FastAPI + AI Engine
   ├─ app/
   │  ├─ main.py, config.py, db.py, models.py, schemas.py, storage.py, seed.py, campus.json
   │  ├─ routers/                 # auth, users, items, reports, matches, verification, admin, stats
   │  └─ ai/
   │     ├─ gemini_client.py, mock_client.py, prompts.py, pipeline.py, trace.py, config.json
   │     ├─ agents/               # intake.py, vision.py, matcher.py, verification.py, decision.py, coordinator.py
   │     └─ engine/               # retrieval.py, signals.py, fusion.py, risk.py, geo.py, tiers.py
   └─ tests/                      # test_signals.py, test_fusion.py, test_pipeline_mock.py, test_api.py
```

---

## Quick Start (< 5 Minutes)

### 1. Configure Environment
Copy `.env.example` to `.env`:
- For **zero-key offline demo**: keep `LOST_AND_FOUND_MOCK=true` and `DATABASE_URL=sqlite:///./reunite.db`.
- For **live AI + cloud**: set `GEMINI_API_KEY`, set `LOST_AND_FOUND_MOCK=false`, and optionally add `DATABASE_URL` (Neon Postgres) and `CLOUDINARY_*` credentials.

### 2. Install & Seed

**Windows (PowerShell):**
```powershell
npm install
cd frontend; npm install; cd ..
cd backend; pip install -r requirements.txt; cd ..
npm run seed
```

**macOS / Linux:**
```bash
npm install
(cd frontend && npm install)
(cd backend && pip install -r requirements.txt)
npm run seed
```

### 3. Run Both Servers
```bash
npm run dev
```
- **Web App:** `http://localhost:3000`
- **FastAPI & Swagger Docs:** `http://localhost:8000/docs`

### 4. Run Tests
```bash
npm test
```

### Demo Accounts (Seeded)
- **Admin / Security Desk:** `admin@reunite.local` / `Admin@12345`
- **Student Users:** `aarav@aurora.edu` / `User@12345` (see [`backend/app/seed.py`](backend/app/seed.py) for all seeded accounts)

---

## Documentation
- [System Architecture](docs/ARCHITECTURE.md)
- [Engineering Assumptions](docs/ASSUMPTIONS.md)
- [Live Demo Script](docs/DEMO_SCRIPT.md)
