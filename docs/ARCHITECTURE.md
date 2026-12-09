# Reunite AI – System Architecture

## 1. High-Level Overview
Reunite AI follows a **hybrid AI + deterministic code** architecture:
- **LLMs extract, compare, and explain** via strict Pydantic JSON schemas (`google-genai` SDK with `GEMINI_MODEL_FAST`, `GEMINI_MODEL_PRO`, `GEMINI_EMBED_MODEL`).
- **Deterministic Python code calculates** all retrieval filters, signal scores, fusion weights, fraud risk scores, confidence tiers, and policy routing.
- **Offline Mock Mode** (`LOST_AND_FOUND_MOCK=true` or missing/failing API key) swaps in `backend/app/ai/mock_client.py` so the full multi-agent trace, matching, verification, and handover work with zero internet.

## 2. Six-Agent Catalog
| Agent | Model Tier | Responsibility |
|---|---|---|
| **Intake** | Fast (`gemini-2.5-flash`) | Normalizes free text & synonyms (`earbuds = earphones`), extracts attributes & value tier. |
| **Vision** | Pro (`gemini-2.5-pro`) | `describe`: extracts visual attributes, OCR identifiers, `sensitive` flag. `compare`: Top-3 visual item matching. |
| **Matcher** | Pro (`gemini-2.5-pro`) | Writes a concise <=2 sentence explanation citing agreeing & conflicting signals. |
| **Verification** | Pro (gen) / Fast (grade) | Generates 3 hidden-profile questions + 1 decoy trap; grades answers semantically. |
| **Decision** | Policy Code + Fast | Applies Tier A/B/C, risk > 0.60, and high-value Security Desk routing rules + audit rationale. |
| **Coordinator** | Fast (`gemini-2.5-flash`) | Drafts privacy-safe owner/finder messages, handover instructions, and 3 pickup slots. |

## 3. Pipeline Orchestration & Live SSE Trace
1. **Ingest**: Validates up to 4 JPG/PNG/WebP uploads (<= 5 MB), strips EXIF via Pillow, saves item with `status="processing"`.
2. **Parallel Extraction** (`asyncio.gather`): Runs `intake` and `vision.describe` concurrently.
3. **Entity Resolution**: Merges Intake + Vision into `public_profile` and restricted `hidden_profile`; computes text & image embeddings.
4. **Stage-1 Retrieval**: Hard filters (opposite type, compatible category, `found_at >= time_from`, not same user) + cosine similarity -> **Top-20**.
5. **Stage-2 Signals**: Visual (`0.25`), Text (`0.20`), OCR/ID (`0.15`), Geo via Dijkstra on `campus.json` (`0.12`), Temporal (`0.10`), Registry (`0.08`, N/A in MVP), Evidence (`0.05`, N/A in MVP), Prior (`0.05`). Top-3 get Vision `compare`.
6. **Fusion (`fusion.py`)**: Renormalizes weights over available signals, boosts by independent agreement `0.85 + 0.15 * agreement`, applies conflict penalties, fast-paths exact identifiers (`>= 0.99`), computes `confidence = final * (0.7 + 0.3 * coverage)`.
7. **Verification & Handover**: Adaptive questioning (max 3 attempts, 24h lock + Security Desk escalation at 0) -> QR token + 6-digit OTP -> dual/admin confirmation -> `closed`.

## 4. Security & Privacy Controls
- Passwords hashed with `bcrypt`; JWT stored in `httpOnly`, `SameSite=Lax` cookies.
- Found item `hidden_profile`, `identifiers`, `brand`, and `location_text` are redacted from all public responses; verification `expected_answer` values never leave the server.
- All state changes and AI decisions append to `audit_logs`.
