# Security Policy & Threat Model — Reunite AI

## Protected Assets & Guarantees
1. **User Credentials & Sessions**
   - Passwords hashed with `bcrypt` (`bcryptjs`, cost 10).
   - Sessions use `HS256` JWTs (`jose`) with unique `jti` and `iat` claims stored strictly in `httpOnly`, `SameSite=Lax` cookies (`Secure=true` in HTTPS production).
   - Admin accounts are seeded exclusively from `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables; no fixed demo admin passwords ship in application code or documentation.

2. **Private Ownership Clues & Verification Ground Truth**
   - Public Found item listings and unprivileged API views never expose `hidden_profile` (brand, distinguishing marks/scratches, contents, identifiers/serials) or sensitive photos (`sensitive_photo=true`, `photo_public=false`, `category="id_card"`).
   - `GET /api/reports/[id]` and `GET /api/reports/[id]/trace` enforce authenticated owner-or-admin access (`401` unauthenticated, `403` non-owner) and strip `hidden_profile` / `identifiers` / `expected_answer` from streamed payloads.
   - Expected answers to ownership questions are stored server-side only and stripped before reaching the client.
   - Same-user lost/found matching is blocked by default (`DEMO_MODE=false`) so claimants cannot self-approve claims.

3. **Brute-Force & Replay Protection (Handover OTP & QR Tokens)**
   - Both the 6-digit OTP and QR handover token are stored in Postgres strictly as `HMAC-SHA256` digests (`otp_hash`, `qr_token_hash`) keyed with `SECRET_KEY` — a database snapshot leak cannot reveal valid codes.
   - Handover tokens expire after **24 hours**, reject after **5 failed attempts** (`otp_locked_until`), and are redeemed atomically as **single-use** (`used_at IS NULL`).

4. **API Abuse, CSRF & Prompt Injection**
   - Mutating routes validate `Origin` against permitted host/app origins (`403 CSRF_ORIGIN_BLOCKED`).
   - A shared Postgres-backed sliding-window limiter (`rate_limits` table) protects login, signup, claims, verification, image uploads, and OTP confirmation across serverless instances (`429 RATE_LIMITED`).
   - Uploaded images undergo decompression-bomb validation (`sharp`, `<= 36 MP`, `<= 5 MB`) and EXIF/GPS metadata stripping prior to Cloudinary storage.
   - User-provided strings and OCR text pass through `sanitizeUntrustedText` inside XML-delimited blocks before LLM calls.
   - Security response headers enforced globally: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`.

## Out of Scope (Current MVP)
- Multi-factor authentication (WebAuthn/TOTP) for Security Desk administrators.
- Hardware QR scanner kiosks / physical turnstile integration.
- Distributed external Redis caching (currently shared via Neon Postgres `rate_limits` and `ai_cache` tables).
- Cross-institution federation / SSO (SAML / OIDC).

## Reporting a Vulnerability
Do not open public issues for unpatched vulnerabilities. Rotate exposed credentials immediately and contact the repository maintainer privately via GitHub Security Advisories.
