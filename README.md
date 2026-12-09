# lostnfound — Reunite AI

![CI](https://github.com/kamalyad4v/lostnfound/actions/workflows/ci.yml/badge.svg)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> **"Lost it. Found it. Reunited."**  
> AI-powered campus Lost & Found platform built with Next.js App Router, TypeScript, Neon Postgres, Cloudinary, and Google Gemini.

---

## 60-Second "Try It" Walkthrough

1. **Create an account or log in:** Open `/signup` (or `/login`) and register as a student.
2. **Report a Lost Item (`/lost/new`):** Describe the lost item (for example, a black wallet lost near `LIBRARY`), attach a photo and private clues (contents/scratches), and submit.
3. **Watch Live Multi-Agent Matching (`/reports/[id]`):** Follow Intake, Vision OCR, Geo Dijkstra, Temporal, and Matcher agents stream live progress via SSE.
4. **Report / Browse Found Items (`/found`, `/found/new`):** Found items expose only a redacted public summary; sensitive photos (`id_card`, bank cards, faces) are automatically hidden.
5. **Claim & Verify Ownership (`/matches/[id]`):** Answer 3 hidden-detail questions plus 1 decoy trap; passing unlocks a single-use handover QR token and 6-digit OTP (stored as HMAC hashes with a 24-hour expiry).
6. **Confirm Handover (`/admin`):** Security Desk staff confirm the single-use OTP or QR token to close the case and notify both parties.

---

## 1. Chosen Vertical

- **Vertical:** *Campus Life · Automation · Image Intelligence · Multi-Agent Collaboration*
- **Problem:** Campus lost-property reporting is scattered across group chats and notice boards, offering low recovery rates, exposed sensitive ID photos, and manual guesswork during ownership verification.
- **Solution:** Reunite AI unifies intake, visual/OCR extraction, geospatial and temporal matching, decoy-protected ownership challenges, and QR/OTP Security Desk handovers in one platform.

## 2. Approach & Logic

Reunite AI separates language understanding from deterministic scoring:

- **LLMs extract, visually compare, grade semantically, and explain.**
- **TypeScript code computes** retrieval filtering, all signal weights, penalties, fraud risk (`> 0.60`), confidence tiers, and handover state transitions.
- **Privacy by design:** Each item splits into a redacted `public_profile` and a server-restricted `hidden_profile`. Same-user matching is disabled in production (`DEMO_MODE=false`) to prevent self-verification bypass.

## 3. How the Solution Works

```text
Report + Photos (EXIF-stripped -> Cloudinary)
  ├── Intake Agent (text normalization & value tier)
  └── Vision Agent (visual features, OCR, sensitive photo flag)
        ▼
  Entity Resolution (public_profile vs hidden_profile) + Embeddings
        ▼
  Stage-1 Retrieval (Top-20) -> 8-Signal Scoring + Fusion (Tier A/B/C)
        ▼
  Matcher + Risk Engine + Decision Routing + Coordinator Alerts
        ▼
  Claimant Verification (3 hidden Qs + 1 decoy) -> Single-use QR/OTP Handover
```

Full architectural tables, signal weights, risk rules, and bundle metrics live in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Threat model details live in [`SECURITY.md`](SECURITY.md) and [`ACCESSIBILITY.md`](ACCESSIBILITY.md).

## 4. Assumptions Made

Full list in [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md):
1. **Campus Graph (`campus.json`):** Models 12 campus buildings and walking distances in meters; configurable per institution.
2. **Privacy Over Direct Chat:** Finders and claimants never see each other's contact details; recovery coordinates through anonymized notifications and the Security Desk.
3. **High-Value Safeguard:** Phones, laptops, ID cards, keys, and calculators route to Security Desk review even after automated verification.
4. **Offline Deterministic Mode:** Setting `LOST_AND_FOUND_MOCK=true` or running `npm test` runs without external API keys.
5. **Single-Runtime Full Stack:** UI and API routes share one Next.js workspace (`frontend/`) deploying cleanly to Vercel against Neon Postgres (`frontend/vercel.json`).

---

## Local Setup

```bash
cp .env.example .env      # Fill DATABASE_URL, ADMIN_EMAIL, ADMIN_PASSWORD, SECRET_KEY
npm install
npm run seed              # Provisions admin from env vars (add DEMO_MODE=true for sample data)
npm run dev               # Starts app + API routes at http://localhost:3000
```

```bash
npm run test              # Unit & security suite (offline mock mode, Vitest)
npm run typecheck         # TypeScript check
npm run lint              # ESLint check
npm run build             # Next.js production build
```

Deploy on **Vercel** with Root Directory set to `frontend` ([`frontend/vercel.json`](frontend/vercel.json)).
