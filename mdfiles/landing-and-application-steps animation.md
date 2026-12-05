# Landing Page and Application Form: Step-by-Step Build Guide

For Codex. Do the steps in order. Each step ends with a check so you know it is done before moving on.

Design reference: the "Design" artifact, board 1 (Landing page + calculator) and board 2 (Application). Colors, fonts and tokens come from `blue-ui-redesign-spec.md`, section 1. Do step 0 of this guide first.

---

## What already exists in the repo (read before changing anything)

| File | What it does today |
|---|---|
| `app/page.tsx` (115 lines) | Landing page, slate and indigo styling, links to `/apply` and `/calculator` |
| `app/calculator/page.tsx` (221 lines) | Separate calculator page using `generateSchedule` from `@/lib/loan/engine` and `decimal.js` |
| `app/apply/page.tsx` (244 lines) | One-page application form, client component, shows an estimate with `generateSchedule`, posts JSON to `/api/public-applications` |
| `app/api/public-applications/route.ts` | Validates with `publicLoanApplicationSchema`, silently accepts honeypot field `website`, hashes the IP, calls Supabase RPC `submit_public_application`, returns `{ submitted: true, reference }` |
| `lib/validations.ts` | `publicLoanApplicationSchema` (Zod 4) |
| `lib/loan/engine.ts` | `generateSchedule`, rate 0.05, styles `EQUAL_PRINCIPAL`, `EQUAL_PAYMENT`, `LUMP_SUM` |

## Rules

1. Change look and layout only. Do **not** change `lib/loan/engine.ts`, `publicLoanApplicationSchema`, the API route, or the Supabase function. Applications must keep arriving in the admin queue exactly as now.
2. Keep every field name and value the API expects: `full_name`, `birth_date`, `phone`, `address`, `employer`, `monthly_income`, `id_type`, `id_number`, `amount`, `term_months`, `purpose`, `repayment_style`, `consent`, and the hidden honeypot `website`.
3. Use the real engine for every number shown. Never hard-code sample figures from the design (₱3,940.34 and others are examples only).
4. Use shadcn components where they exist (`Button`, `Input`, `Label`, `Select`, `Textarea`, `Checkbox`, `Accordion`, `Progress`, `Card`, `Badge`). No raw hex values: use the tokens.
5. No document upload on the public form. The repo has none and the current page tells applicants that staff collect documents during review. Keep that. (See "Later" at the end.)

---

## Step 0: Tokens and font (once)

1. Add the CSS variables and `@theme inline` block from `blue-ui-redesign-spec.md`, section 1, to `app/globals.css`.
2. Load Geist with `next/font/google` in `app/layout.tsx`, remove the Arial rule, and set metadata title to `MaiBuddy Lending`.
3. Add `tabular-nums` to the body or to money elements.

Check: `npm run build` passes; the page background is `#F8FAFC` and text is `#0F172A`.

---

# Part A: Landing page (`app/page.tsx`)

## A1. Split into components

Create `components/landing/` with: `SiteHeader`, `Hero`, `LoanCalculator`, `KeyFacts`, `HowItWorks`, `SchedulePreview`, `Faq`, `CtaBand`, `SiteFooter`. `app/page.tsx` only composes them. This keeps each piece small and testable.

Check: the page renders with the old content unchanged except structure.

## A2. Shared calculator logic

1. Create `lib/loan/estimate.ts` exporting `buildEstimate({ amount, months, style })` that calls `generateSchedule` with rate `0.05`, `startDate: new Date()`, and returns: `rows` (month, interest, principal, payment, balance), `firstPayment`, `totalInterest`, `totalRepay`.
2. Use `Decimal` for all math. Convert to numbers only when formatting.
3. Use this helper in the landing calculator and in the application summary so both always match.
4. Money formatting: `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })`.

Check: a unit test for `buildEstimate` with ₱20,000, 6 months, `EQUAL_PAYMENT` equals the engine output row for row.

## A3. Header

- Deep blue (`--brand-deep`) bar, max width 1200px, padding 18px 24px.
- Left: 34px rounded square in `--primary` with a coin icon (Lucide `CircleDollarSign`) plus "Mai Lending".
- Right nav: "How it works", "Schedule", "FAQ" (anchor links `#how`, `#schedule`, `#faq`), "Log in" (to `/login`), and an "Apply now" button (`--primary`, to `/apply`).
- Mobile (< 768px): collapse the links into a menu button (shadcn `Sheet`); keep "Apply now" visible.

Check: all links work; keyboard Tab order is logical; menu opens and closes on mobile.

## A4. Hero

- Background `--brand-deep`, white text, padding 40px 0 88px.
- Left column: pill "PERSONAL LOANS · 5% PER MONTH, DIMINISHING" (`--brand-deep-2` background, `--primary-light` text); H1 "Borrow what you need. Pay interest only on what you still owe." (54px desktop, 36px mobile); lead paragraph in light blue; three check bullets; two trust chips (registration number, "Encrypted ID uploads" only if true, otherwise remove).
- Right column: the calculator card (A5). Columns stack below 1024px, text first, calculator second.
- Replace placeholder `[SEC registration no.: add yours]` with the real number, or remove the chip until you have it.

Check: no horizontal scroll at 390px; H1 wraps cleanly.

## A5. Calculator card (`LoanCalculator`)

1. Client component. State: `amount` (default 20000), `months` (default 6), `style`.
2. Amount slider: min 1,000, max 100,000, step 1,000, plus a number input beside it so users can type an exact value. Months slider: 1 to 12.
3. Repayment style: segmented control with two options in the design ("Same payment each month" = `EQUAL_PAYMENT`, "Lower payment over time" = `EQUAL_PRINCIPAL`). Keep `LUMP_SUM` as a third option because the apply form supports it.
4. Result panel (`--primary-soft` background): label "Monthly payment" or "First payment", big number in `--primary-ink`, note line, then Total interest and Total to repay. All from `buildEstimate`.
5. Button "Apply for ₱X" links to `/apply?amount=X&term=Y&style=Z` so the form is prefilled (see B2).
6. Disclaimer: "Estimate only. Your final terms are shown on your offer before you accept."
7. Accessibility: each slider has a visible label, `aria-valuetext` such as "₱20,000" and "6 months", and the result has `aria-live="polite"`.
8. Keep `app/calculator/page.tsx` working. Either redirect it to `/#calculator` or reuse `LoanCalculator` there so there is one implementation.

Check: change each control and confirm the numbers equal the schedule table in A8.

## A6. Key facts strip

White card overlapping the hero by 44px, three items: "5% a month", "3 steps", "No compounding". Values in `--primary`, descriptions in muted text. Wrap to one column on mobile.

## A7. How it works (`#how`)

Three white cards with number chips (`--primary-soft`, text `--primary-ink`). Copy must match the real process:
1. Pick amount and term.
2. Apply with your details.
3. Get a decision from staff, then repay.

Do not mention a borrower dashboard, tracking link or document upload: they do not exist in this system. Remove those phrases from the design copy.

## A8. Schedule preview (`#schedule`)

- Heading "Your schedule, month by month" and a sentence using the current calculator values.
- Table: Month, Interest, Principal, Payment, Balance after. Header `--muted` background, payment column in `--primary-ink`. Wrap in `overflow-x-auto` with `min-width: 620px`.
- Rows come from `buildEstimate(...).rows`, so they update with the calculator. Use a shared state (lift state to a small client wrapper around `Hero` and `SchedulePreview`, or a React context).

Check: change the calculator, the table updates; the last row balance is 0.00.

## A9. FAQ (`#faq`)

Use shadcn `Accordion`, 4 questions. Fill the bracketed placeholders with real terms before launch: documents required, late-payment terms and penalty (must match the actual penalty rules in the system), early payment.

## A10. CTA band and footer

- CTA: `--primary` background, white heading, white sub-text, white button with `--primary-ink` text linking to `/apply`.
- Footer: company name, registration number, address, links to Terms, Privacy notice, Loan disclosure. Create real pages or remove the links; do not ship `#` links.

## A11. SEO and performance

- `metadata` for the landing page: title, description, Open Graph.
- Only one `<h1>`. Headings in order. Landmarks: `header`, `main`, `footer`.
- No layout shift when the calculator updates (fixed heights for the result panel).

## A12. Landing checks

- [ ] No green brand colors remain on the page
- [ ] Calculator, schedule and apply link all agree
- [ ] Works at 390px, 768px, 1280px
- [ ] Lighthouse accessibility 95 or above, no contrast failures
- [ ] Every `[bracketed placeholder]` is filled or removed

---

# Part B: Application form (`app/apply/page.tsx`)

The design shows a 3-step flow. The repo has one page. Build the steps on the same page with the same submit, so nothing changes on the server.

| Step | Contents | Maps to fields |
|---|---|---|
| 1. Loan | Amount, term, repayment style, purpose | `amount`, `term_months`, `repayment_style`, `purpose` |
| 2. Your details | Name, birth date, phone, address, employer, income, ID type and number (optional) | `full_name`, `birth_date`, `phone`, `address`, `employer`, `monthly_income`, `id_type`, `id_number` |
| 3. Review and submit | Read-only summary, consent checkbox, submit | `consent` |

The design's step 3 "Documents and review" becomes "Review and submit" because the public form does not upload documents.

## B1. Structure

1. Create `components/apply/`: `ApplyHeader`, `Stepper`, `StepLoan`, `StepDetails`, `StepReview`, `LoanSummaryCard`, `PrivacyNote`, `SuccessPanel`.
2. In `app/apply/page.tsx` keep a single `form` state typed as the existing `ApplicationForm`, plus `step` (1 to 3), `submitting`, `error`, `reference`.
3. Keep the hidden honeypot input named `website` (visually hidden, `tabIndex={-1}`, `autoComplete="off"`, `aria-hidden`). Never remove it.

Check: submitting from step 3 sends exactly the same JSON body as the old page.

## B2. Prefill from the calculator

Read `amount`, `term`, `style` from `useSearchParams()`. Validate: amount 1,000 to 100,000, term 1 to 12, style in the allowed list. Ignore invalid values. Do not read any personal field from the URL.

## B3. Header and stepper

- Header: white, bottom border, logo left, "Save and exit" link right to `/`. Show the "Saved just now" pill only if you implement draft saving (B8); otherwise hide it.
- Stepper: 3 items. Done = `--primary` circle with check and `--primary-ink` label. Current = `--brand-deep` circle with number, bold label. Upcoming = outlined circle with `--input-strong` border. Below it, `Progress` bar: 33%, 66%, 100%.
- Mark the current step with `aria-current="step"`. Move focus to the step heading when the step changes.

## B4. Step 1: Loan

1. Amount input with `₱` prefix, `inputMode="numeric"`; term select (1 to 12 months); repayment style as three radio cards (Equal principal, Equal payment, Lump sum) with a one-line explanation each; purpose textarea (min 3 characters, matches the schema).
2. Live summary card on the right (B7).
3. "Continue" validates only this step's fields.

## B5. Step 2: Your details

- Two-column grid on desktop, one column below 640px. Inputs 52px high, border `--input-strong`, radius 12px, focus ring `--ring`.
- Fields and rules (mirror the Zod schema, do not loosen it):
  - Full name: at least 2 characters.
  - Birth date: valid date before today.
  - Mobile number: at least 7 digits, only digits and `+().- `.
  - Address: at least 5 characters.
  - Employer: optional.
  - Monthly income: optional number, 0 or more, helper "We use this to check that your monthly payment fits your budget."
  - ID type and ID number: optional, label them clearly as optional.
- "Back" and "Continue" buttons.

## B6. Step 3: Review and submit

1. Read-only summary of everything entered, each group with an "Edit" link that returns to its step.
2. Consent checkbox with the exact consent wording your lawyer approves (the schema requires `consent: true`).
3. Short note under the button: "Please do not submit passwords or bank account credentials. Staff will contact you about documents during review." (keeps the current meaning.)
4. Submit button shows a spinner and "Submitting..." and is disabled while sending.
5. Errors: show the API's `error` text in a `role="alert"` banner above the button. Keep the user's data in the form.

## B7. Loan summary card (right column)

- Title "Your loan" with an "Edit" link to step 1.
- Big amount, term, pill "5% per month on remaining balance".
- Rows: Monthly payment (or First payment for equal principal), Total interest, Total to repay, all from `buildEstimate`.
- Note: "Your final offer is confirmed after we review your application."
- Below it, the privacy card (`--primary-soft`, lock icon). Only claim "encrypted" if true for the stored data; otherwise say "used only to review your application".
- Right column stacks under the form on mobile.

## B8. Draft saving (optional, do last)

The design shows autosave. Only do this if you want it.
1. Save only non-sensitive step 1 fields to `sessionStorage` (amount, term, style, purpose). Do not store birth date, phone, address, income or ID number in the browser.
2. Wrap reads and writes in try/catch; the form must work without storage.
3. Clear storage after a successful submit.

## B9. Success state

Replace the form with `SuccessPanel`: check icon in `--primary-soft`, "Application submitted", the reference number (from `result.reference`) in large type with a copy button, "What happens next" (staff review, contact by phone), and a "Back to home" button. Move focus to the panel heading. Reset the form.

## B10. Error and edge cases

| Case | Behavior |
|---|---|
| 400 validation error | Show message from API; stay on the current step |
| 429 rate limit | Show the API's message; do not retry automatically |
| 503 or network failure | Friendly message, keep the form data, allow retry |
| Honeypot filled | Server returns 202; show the normal success panel (bots see nothing different) |
| Refresh on step 2 or 3 | Return to step 1 (no personal data is stored, so nothing leaks) |
| Browser back button | Moves to the previous step, not away from the page (use `history.pushState` or step in the URL hash) |

## B11. Application checks

- [ ] A test application submitted from the new form appears in the admin Applications queue with the same field values as the old form produced
- [ ] The reference number is shown after submit
- [ ] Each step blocks on invalid input with a clear message next to the field
- [ ] Estimate on the form equals the landing calculator for the same inputs
- [ ] Works with keyboard only, and with a screen reader (labels, errors announced, focus moves between steps)
- [ ] 390px width: no horizontal scroll, buttons at least 44px high
- [ ] No green brand colors remain

---

## Order of work

1. Step 0 (tokens, font)
2. A2 (`buildEstimate`) and its test
3. A1, A3 to A10 (landing)
4. B1 to B7, B9, B10 (application)
5. B8 (draft saving, optional)
6. A11, A12, B11 (checks)

## Later (not in this pass)

- Document upload on the public form (ID and proof of income) with private storage, file type and size limits, and virus scanning. This needs new database and storage policies, so plan it separately.
- A borrower tracking link or dashboard. The designs for it were removed from this scope.
- Multi-lender branding (name, logo, rate from settings) as described in `white-label-revenue-share-plan.md`.

---

# Appendix: Landing page animations (CSS only)

Matches the animated landing board in the design. No animation library needed. Put the keyframes and classes in `app/globals.css` (or a `landing.css` imported by the landing components). Use Tailwind `motion-safe:` variants if you prefer utility classes.

## Keyframes

```css
@keyframes fadeUp   { from { opacity: 0; transform: translateY(18px) } to { opacity: 1; transform: none } }
@keyframes fadeDown { from { opacity: 0; transform: translateY(-14px) } to { opacity: 1; transform: none } }
@keyframes slideIn  { from { opacity: 0; transform: translateX(28px) scale(.98) } to { opacity: 1; transform: none } }
@keyframes floaty   { 0%, 100% { transform: translate3d(0,0,0) } 50% { transform: translate3d(0,-24px,0) } }
@keyframes sheen    { from { background-position: 0% 50% } to { background-position: 200% 50% } }
```

## What animates

| Element | Animation | Timing |
|---|---|---|
| Header | `fadeDown` on load | .6s |
| Hero pill, H1, lead text, check list, trust chips | `fadeUp` on load, staggered by .1s (delays .1s, .2s, .3s, .42s, .54s) | .7s, `cubic-bezier(.2,.7,.2,1)` |
| Calculator card | `slideIn` from the right on load | .8s, delay .3s |
| Hero background | Two blurred blue orbs (`--primary` at 35% and `--primary-light` at 22%) drifting with `floaty`; `aria-hidden`, `pointer-events: none`, hero is `overflow: hidden` | 9s loop, second orb offset by -4s |
| Section headings, key facts strip, "How it works" cards, schedule table | Reveal on scroll with `fadeUp` using `animation-timeline: view()` and `animation-range: entry 0% entry 45%` | scroll-driven |
| "How it works" cards | Also lift 6px on hover with a soft shadow and blue border | .25s |
| Primary buttons (Apply now, Apply for ₱X, CTA) | Hover: rise 2px with a blue glow; active: press to 98% | .18s |
| Nav links | Underline grows from the left on hover | .25s |
| FAQ items | Border tint on hover; answer fades up when opened | .35s |
| CTA band | Slow moving blue gradient (`sheen`, 200% background size) | 8s loop |

## Rules

1. **Scroll reveal is progressive.** Put the `animation-timeline: view()` rules inside `@supports (animation-timeline: view()) { ... }`. Browsers without support show the content immediately, with no hidden elements.
2. **Respect reduced motion.** This block is required:
   ```css
   @media (prefers-reduced-motion: reduce) {
     *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
   }
   ```
3. Animate only `transform`, `opacity`, and `background-position`. Do not animate width, height, top or left.
4. The hero must not shift layout when animations run: elements keep their space (`both` fill mode, transforms only).
5. The calculator and schedule table must not replay their entrance animation when the sliders change. Apply the entrance classes only to elements that are not re-created by state updates, and test this: drag a slider and confirm nothing flickers.
6. Keep the orbs behind content (`position: absolute` inside a `position: relative` container, content above) and cheap: two orbs only, `filter: blur(70px)`. If scrolling feels heavy on low-end phones, hide the orbs below 640px.
7. No animation may carry meaning on its own, and nothing may auto-play longer than 5 seconds except the decorative loops (orbs and CTA gradient), which stop under reduced motion.

## Check

- [ ] Load: header drops in, hero text rises in sequence, calculator slides in
- [ ] Scroll: headings, key facts, cards and table fade up as they enter
- [ ] Hover: cards lift, buttons rise, nav underline grows, FAQ border tints
- [ ] With "Reduce motion" turned on in the OS, nothing moves
- [ ] Moving the sliders does not restart any entrance animation
- [ ] No console errors; Lighthouse performance not worse than before
