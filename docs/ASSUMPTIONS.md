# Architecture & Product Assumptions

This file documents all key engineering and product decisions made for **Reunite AI**:

1. **Pure Next.js Full-Stack Runtime:** All API routes (`frontend/app/api/**`), authentication, PostgreSQL persistence, Cloudinary media processing, multi-agent AI orchestration (`frontend/lib/server/ai/**`), and UI run natively in Next.js 16 App Router (TypeScript) for zero-friction single-project deployment on Vercel.
2. **Brand Constant:** `BRAND = "Reunite AI"` is centralized in `frontend/lib/constants.ts` and `BRAND_NAME` in `frontend/lib/server/config.ts` (`NEXT_PUBLIC_BRAND` env var) for instant white-labeling.
3. **Gemini Resilience Chain:** Uses `@google/genai` configured via `GEMINI_MODEL_FAST`, `GEMINI_MODEL_PRO`, and `GEMINI_EMBED_MODEL`. Calls route via Neon AI Gateway (if active), direct Gemini API (automatically falling back from Pro to Fast if Pro returns 429 quota/404), and deterministic `mockClient.ts` when `LOST_AND_FOUND_MOCK=true` or keys are absent.
4. **Database & Vector Similarity:** Uses Neon Lakebase Postgres via `pg` + `@vercel/functions` (`attachDatabasePool`). Text and image embeddings are stored as `JSONB` float arrays and ranked via cosine similarity with zero extra extensions required.
5. **Authentication & Cookie Security:** JWT tokens (`jose`) are stored in `httpOnly`, `SameSite=Lax` cookies (`reunite_token`) on the exact same origin as the Next.js UI, paired with `Origin` CSRF validation on mutations and `bcrypt` password hashes (`bcryptjs`).
6. **Campus Graph (`campus.json`):** Models 12 Aurora University-style campus nodes (`MAIN-GATE`, `SEC-DESK`, `LIBRARY`, `CANTEEN`, `LAB-BLK`, `HOSTEL`, `SPORTS`, etc.) with walking-distance edges in meters and Laplace-smoothed category-location priors.
7. **Value Tiers & Handover Safeguards:** Items classified as `high` value (laptop, phone, ID card, keys, calculator) always route through Security Desk confirmation (`needs_review`) even after passing claimant verification.
8. **Privacy & Redaction:** Public Found item listings expose only category, color, campus node, date window, and cover photo (auto-hidden if `sensitive_photo=true` or `photo_public=false`). Hidden clues and expected verification answers never leave the server.
9. **Same-User Testing & Verification Support:** Candidate retrieval skips self-matching (`cand.id !== source.id`) rather than blocking items under the same account, letting testers and judges verify end-to-end Lost-vs-Found workflows from a single login.
