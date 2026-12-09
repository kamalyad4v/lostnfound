# Reunite AI – Live Demo Script (PromptWars)

1. **Home Page (`/`)**: Show the hero scanning animation, live stats strip (`Items Reported`, `Matches Detected`, `Items Reunited`, `Avg. Time to Match`), the 4-step About Us timeline, and the interactive 6-Agent diagram.
2. **Sign Up (`/signup`)**: Click **Sign up** in the navbar and register a new student account (e.g., `ananya@aurora.edu` / `Campus@2026`).
3. **Report Lost Wallet (`/lost/new`)**:
   - Click **Add Your Lost Item** in the navbar.
   - Step 1: Title `"Black Fastrack wallet"`, Category `Wallet`, Color `black`, Brand `Fastrack`, Description `"Black leather Fastrack wallet lost in the library"`.
   - Step 2 (Private): Contents `"college ID card, metro card"`, Marks `"scratch near zip"`.
   - Step 3 (Where & When): Campus Node `Central Library (LIBRARY)`, Last seen window `6 hours ago` to `5 hours ago` (or `1:15–1:45 PM` before the found wallet).
   - Step 4: Submit.
4. **Live Agent Trace (`/reports/{id}`)**:
   - Watch `ingest` -> parallel `intake` + `vision` -> `entity_resolution` -> `retrieval` -> `scoring` -> `fusion` -> `matcher` -> `decision` -> `coordinator` stream live via SSE.
   - Reload the page to show trace persistence.
5. **Explainable Match (`/matches/{id}`)**:
   - Open the ~85–90% confidence match to the seeded found wallet.
   - Point out the side-by-side comparison, SVG campus map pins, `SignalRadar` chart, and per-signal bars.
6. **Adaptive Verification with Decoy Trap**:
   - Click **Start Ownership Verification**.
   - Answer the hidden content/mark/identifier questions accurately and answer **"No"** to the decoy trap question.
   - Result: **Ownership Verified!** Handover QR code + 6-digit OTP unlocked.
7. **Handover Slot & Security Desk Close (`/admin`)**:
   - Select a pickup slot on the handover panel and note the 6-digit OTP.
   - Log out and log in as Admin (`admin@reunite.local` / `Admin@12345`), open **Security Desk** (`/admin`), enter the 6-digit OTP, and click **Close Case**.
   - Return to Home (`/`) and show **Items Reunited** incremented!
8. **Watch-List & Continuous Matching**:
   - Report an unmatched item (e.g., `"Blue umbrella"` at `MAIN-GATE`) -> verify `"Added to Campus Watch-List"` and public listing in **Lost Section** (`/lost`).
   - Show the **Immutable Audit Log** in `/admin` and the **Offline AI Mode** badge.
