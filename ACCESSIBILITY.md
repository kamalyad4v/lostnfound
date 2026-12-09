# Accessibility Verification — Reunite AI

Reunite AI targets **WCAG 2.1 Level AA** across all user flows (home landing, 3D & List item catalogs, lost/found intake wizards, claim verification, OTP handover, and Security Desk admin).

## 1. Automated Testing (`@axe-core/playwright`)
Executed via [`scripts/a11y-audit.mjs`](scripts/a11y-audit.mjs) against the live production Next.js server with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`:

| Page / Flow | Result | Notes |
|---|---|---|
| `/` (Home) | **0 violations** | Keyboard landmarks, focus outlines, contrast-compliant muted copy |
| `/lost` (Catalog LIST view) | **0 violations** | Keyboard-operable cards (`role="button"` + Enter/Space), high-contrast labels |
| `/found` (Catalog LIST view) | **0 violations** | Public redaction + AI-generated descriptive `alt` text |
| `/login` | **0 violations** | `aria-invalid` + `aria-describedby` inline error binding |
| `/signup` | **0 violations** | Password strength meter + `aria-describedby` error messaging |
| `/lost/new` (4-Step Wizard) | **0 violations** | Stepper contrast >= 4.5:1, `aria-pressed` categories, `aria-invalid` / `role="alert"` |
| `/found/new` (4-Step Wizard) | **0 violations** | Full keyboard navigation across categories, chips, pickers, and submit |
| `/admin` (Security Desk) | **0 violations** | Accessible trigger labels on `NotificationBell` and `My Profile` menu |
| `/matches/[id]` (Claim & OTP) | **0 violations** | High-contrast tier pill (`>= 6.5:1`), accessible QR/OTP display & live region |

## 2. Non-WebGL, Reduced-Motion & Low-Power Fallbacks
- Both Three.js (`0.160.0`) WebGL scenes (`BeeHome` on `/` and `SilkGalleryCatalog` on `/lost` and `/found`) are lazy-loaded via `next/dynamic` (`ssr: false`).
- On `prefers-reduced-motion: reduce`, low-power devices (`hardwareConcurrency <= 2` or `deviceMemory <= 2`), or environments without WebGL:
  - `/` skips initializing the WebGL renderer while preserving every landmark, stat, and navigation link.
  - `/lost` and `/found` automatically default directly into the semantic HTML **LIST** catalog (verified by headless Chrome test in `scripts/a11y-audit.mjs`).
  - Users can switch anytime between 3D Gallery and semantic **LIST** mode via the top-bar Search pill, `GALLERY / LIST` toggle, `ENTER THE COLLECTION`, or `Cmd/Ctrl + K`.

## 3. Keyboard, Screen Reader & Visual Controls Implemented
- **Keyboard Focus Rings:** Visible `:focus-visible` outlines (`2px solid #5B3BD1` / `--teal`) across every custom chip, link, drawer trigger, and canvas control.
- **Skip Link & Landmarks:** Skip-to-main link, explicit `<nav>`, `<main id="main-content">`, and `<aside>` drawer semantics.
- **Form Validation (`aria-describedby` + `aria-invalid`):** Auth forms and the 4-step Lost/Found intake wizards bind validation error messages directly to their inputs and announce step errors via `role="alert"`.
- **AI-Generated Image Alt Text:** Uploaded item photos synthesize descriptive `alt` text via `buildItemAltText()` using `hidden_profile.visual_description` / `public_profile.public_description`, category, color, and campus building.
- **Non-Spammy Live Region:** `AgentTimeline` emits coarse milestone updates (`Multi-agent AI analysis started`, `Computing multi-signal matches`, `Multi-agent AI matching pipeline completed`) through a single `sr-only` `role="status" aria-live="polite"` node rather than wrapping rapidly updating cards.
