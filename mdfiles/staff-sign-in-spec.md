# Staff Sign-In: Implementation Guide (Blue Design)

For Codex. This replaces the earlier `login-page-spec.md`, which did not match the repo. This version is written against the real code in `app/(auth)/login/page.tsx`.

Design reference: the "Design" artifact, board 6 (Staff sign-in, desktop) and board 7 (Staff sign-in, mobile). Colors and tokens come from `blue-ui-redesign-spec.md`, section 1.

---

## 1. What exists today (do not break)

`app/(auth)/login/page.tsx` is a client component that:

- Reads `?error=` on load. Two reasons are handled: `account_not_active` (inactive account, also calls `signOut({ scope: 'local' })`) and `session_expired` (15 minutes of inactivity). It removes the parameter from the URL with `history.replaceState`.
- Validates with `loginSchema` from `lib/validations.ts` (email format, password at least 6 characters).
- Calls `createClient().auth.signInWithPassword({ email, password })` from `@/utils/supabase/client`.
- On success writes `LAST_ADMIN_ACTIVITY_KEY` (from `lib/admin-session`) to `localStorage`, then `router.replace('/dashboard')` and `router.refresh()`.
- Handles three failure types: missing Supabase env vars, network `TypeError`, and anything else.
- Links to `/apply` ("Need a loan? Submit an application").

Related code that must keep working: `proxy.ts`, `app/(admin)/layout.tsx` (redirects to `/login?error=account_not_active`), `app/(admin)/SessionExpiryGuard.tsx` (redirects to `/login?error=session_expired`).

## 2. Rules

1. Change appearance and error messages only. Keep the sign-in call, the redirect to `/dashboard`, the `LAST_ADMIN_ACTIVITY_KEY` write, the `?error=` handling, and the `loginSchema`.
2. **No "Keep me signed in" checkbox.** Staff are signed out after 15 minutes of inactivity, so it would be misleading. (The design boards still show it; ignore it.)
3. **No "Forgot password" link** unless a reset flow exists. There is none today. Show "Ask an administrator to reset your access" instead.
4. **No self sign-up.** The text "No account yet? Ask an admin to create your staff access." stays.
5. Do not reveal whether an email exists. Every wrong-credentials case shows the same message.
6. Never log the password, and never put it in a URL or in `localStorage`.
7. Use shadcn `Button`, `Input`, `Label` and Lucide icons. No raw hex values; use the design tokens.

---

## 3. Step 1: Tokens and font

Done once for the whole app (see `blue-ui-redesign-spec.md`, section 1 and implementation step 1). Check that `--primary`, `--brand-deep`, `--brand-deep-2`, `--danger`, `--warning` tokens and the Geist font exist before starting.

## 4. Step 2: Error mapping (pure function, tested)

Create `lib/auth/login-errors.ts`:

```ts
export type LoginNotice =
  | { kind: 'invalid' }        // wrong email or password
  | { kind: 'locked' }         // too many attempts
  | { kind: 'inactive' }       // account_not_active
  | { kind: 'expired' }        // session_expired
  | { kind: 'config' }
  | { kind: 'network' }
  | { kind: 'unknown' }

export function noticeFromReason(reason: string | null): LoginNotice | null
export function noticeFromAuthError(error: { status?: number; code?: string; message?: string }): LoginNotice
```

Rules:

| Source | Result |
|---|---|
| `?error=account_not_active` | `inactive` |
| `?error=session_expired` | `expired` |
| Supabase error with status 400 and code `invalid_credentials`, or message containing "Invalid login credentials" | `invalid` |
| Supabase error with status 429, or code `over_request_rate_limit`, or code `over_email_send_rate_limit` | `locked` |
| Message "Missing Supabase environment variables" | `config` |
| `TypeError` matching `/fetch\|network/i` | `network` |
| Anything else | `unknown` (log with `console.error`, but not the password) |

Unit test with Jest (the repo has Jest but no React Testing Library, so test this pure function and do the UI by the checklist in section 9): one test per row above, plus an unrecognized reason returns `null`.

Check: `npm test` passes.

## 5. Step 3: Copy

| Notice | Style | Text |
|---|---|---|
| `invalid` | Red | **Email or password is incorrect.** Check them and try again. |
| `locked` | Amber | **Too many attempts.** Wait a few minutes and try again, or ask an administrator to reset your access. |
| `inactive` | Amber | **This account is inactive.** Ask an administrator to reactivate it before signing in again. |
| `expired` | Blue (info) | **You were signed out after 15 minutes of inactivity.** Please sign in again. |
| `config` | Red | Login is not configured. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for this environment, then redeploy. |
| `network` | Red | Could not reach the server. Check your connection and try again. |
| `unknown` | Red | Something went wrong while signing in. Please try again. |

Do not state an exact lockout duration for `locked`: Supabase rate limits vary by project settings and the app does not control them.

Field messages (from `loginSchema`): email "Enter a valid email address", password "Password must be at least 6 characters". Show them under the field, not only in the banner.

## 6. Step 4: Components

Create `components/auth/`:

- `AuthAlert` props: `kind` (`error`, `warning`, `info`), `children`. Renders `role="alert"` (use `role="status"` for `info`), icon plus text, never color alone.
  - error: bg `--danger-bg`, border `--danger-border`, text `#7F1D1D`, icon `--danger`.
  - warning: bg `--warning-bg`, border `--warning-border`, text `#78350F`, icon `--warning`.
  - info: bg `--primary-soft`, border `#BFDBFE`, text `--primary-ink`, icon `--primary`.
- `PasswordInput`: input with a lock icon on the left and a Show/Hide text button on the right (button label toggles, `aria-label` "Show password" or "Hide password", `aria-pressed`). Type switches between `password` and `text`. Always `autoComplete="current-password"`.
- `AuthBrandPanel` (desktop only): the left panel, section 7.
- `LoginForm`: the form and its state (section 8).

`app/(auth)/login/page.tsx` composes `AuthBrandPanel` and `LoginForm`.

## 7. Step 5: Desktop layout (1024px and up)

Two panels side by side, each `flex: 1 1`, minimum full viewport height. Below 1024px, hide the brand panel and use the mobile layout.

**Left, brand panel**
- Background `--brand-deep`, white text, padding 56px 64px, content spaced between top, middle and bottom.
- Top: 40px rounded square in `--primary` with a coin icon (`CircleDollarSign`), "MaiBuddy Lending" 22px/800.
- Middle (max width 520px): pill "STAFF WORKSPACE" (`--brand-deep-2` background, `--primary-light` text, 13px/700, letter-spacing .06em); H2 "Run every loan from one place." 46px/800, line-height 1.1; paragraph "Review applications, record payments and follow up on overdue loans in one secure workspace." in `#BFD3F7`, 18px; three feature rows, each with a 44px tile (`--brand-deep-2`, icon `--primary-light`) and 17px/600 text: "Borrowers and applications" (`Users`), "Payments and ledger" (`CreditCard`), "Collections and reports" (`BarChart3`).
- Bottom: "Staff access only. Sign-ins and changes are logged." (14px, `#93A7D1`) and a decorative bar-chart SVG (`aria-hidden`), bars `--brand-deep-2`, last bar `--primary`. Only keep the "logged" sentence if it is true: the repo has an audit log, but confirm sign-ins are recorded there, otherwise say "Staff access only."

**Right, form panel**
- Background `--background`, padding 32px 40px.
- Top-left: "Back to website" link with an arrow icon to `/`.
- Centered white card, max width 440px, border `--border`, radius 20px, padding 40px, shadow `0 12px 40px rgba(15,23,42,.08)`.
  - H1 "Sign in" 32px/800; sub-text "Use the email and password your admin gave you." 16px, `--secondary-foreground`.
  - Fields (gap 20px): Email, Password.
  - Submit button.
- Under the card: "No account yet? Ask an administrator to create your staff access." and, smaller, "Need a loan? Submit an application" linking to `/apply`.
- Footer: "© MaiBuddy Lending" and a "Privacy notice" link (create the page or remove the link).

## 8. Step 6: Mobile layout (below 1024px, designed at 390 x 844)

- Page background `--background`, flex column, min height 100dvh.
- **Brand band** at the top: `--brand-deep`, padding 28px 24px 64px, logo row (36px mark, "MaiBuddy Lending" 20px/800), H1 "Sign in" 32px/800 white, sub-text "Manage loans, payments and collections." in `#BFD3F7` (max width 230px), decorative bars at bottom right (`aria-hidden`).
- **Form card** overlapping the band by 32px: margin `-32px 16px 0`, white, border `--border`, radius 24px, padding 24px, shadow `0 12px 32px rgba(15,23,42,.10)`. Contents: banner (if any), Email, Password, submit.
- Below the card: "No account yet? Ask an administrator to create your staff access." (centered, 14px) and "Back to website" link (44px tall tap target).
- Footer pinned to the bottom (`mt-auto`): copyright and "Privacy notice".
- Tablet widths (640 to 1023px): same layout, card max width 440px centered, brand band full width.

## 9. Step 7: Field and button specs (both layouts)

- Labels 15px/700 above the field. Email icon and lock icon 20px at the left inside the input, color `--secondary-foreground`.
- Inputs: height 54px, border 1.5px `--input-strong`, radius 12px, font 16px (prevents iOS zoom), left padding 44px (46px on desktop) for the icon, right padding 72px on password for the Show/Hide button. Focus: 3px `--ring` outline with 2px offset.
- Email: `type="email"`, `autoComplete="username"`, `inputMode="email"`, `autoCapitalize="none"`, `spellCheck={false}`. (The repo currently uses `autoComplete="email"`; `username` lets password managers pair the fields correctly.)
- Password: `autoComplete="current-password"`.
- Error state: border `--danger`, message below in 14px/600 `--danger`, `aria-invalid="true"`, `aria-describedby` pointing at the message.
- Submit: height 56px, radius 12px, `--primary` background, white text 17px/800. Hover `--primary-hover`. Loading: spinner (Lucide `Loader2` with `animate-spin`) plus "Signing in...", button disabled. Locked: disabled, background `#64748B`.
- Show/Hide button: 44px tall, minimum 58px wide, text `--primary-hover` 14px/700, radius 9px.

## 10. Step 8: Behavior

1. On mount, read `?error=`, convert with `noticeFromReason`, remove the parameter from the URL, and for `inactive` also call `createClient().auth.signOut({ scope: 'local' })`, exactly as today.
2. On submit: clear the notice; validate with `loginSchema`; if invalid, show field errors (email and password separately) and focus the first invalid field; if valid, call `signInWithPassword`.
3. On Supabase error: `noticeFromAuthError(error)` and show the banner. Move focus to the password field for `invalid`, clear the password value for `invalid`, keep the email.
4. On success: write `LAST_ADMIN_ACTIVITY_KEY`, `router.replace('/dashboard')`, `router.refresh()`. Keep the button in its loading state until navigation completes (do not flash the form).
5. Disable the submit button while loading to prevent double submits. Enter key submits.
6. If the user is already signed in with an active account and opens `/login`, optionally redirect to `/dashboard`. Only add this if `proxy.ts` does not already do it.
7. Do not add any new API route or server action. Sign-in stays client-side as it is now.

## 11. Step 9: Accessibility

- Every input has a visible `<label>` tied with `htmlFor`.
- Banners use `role="alert"` (errors and warnings) or `role="status"` (info) and appear above the fields so screen readers announce them.
- Focus ring visible on every control; tab order: Email, Password, Show/Hide, Sign in, then links.
- Tap targets 44px or more on mobile.
- Contrast: white on `#2563EB` 5.17, `#1D4ED8` on white 6.7, `#64748B` on white 4.76, `#BFD3F7` on `#172554` above 9. No text smaller than 14px.
- Decorative SVGs are `aria-hidden`. The page has one `<h1>` ("Sign in").
- Respect `prefers-reduced-motion`: no spinner animation beyond a simple fade if reduced.

## 12. Step 10: Manual test checklist

Run each case at 390px and at 1280px.

- [ ] Empty submit shows both field errors; focus goes to Email
- [ ] Invalid email format shows the email error
- [ ] Wrong password shows the red banner; password is cleared; focus on password
- [ ] Right credentials for an active staff account land on `/dashboard`
- [ ] Inactive account: opening `/login?error=account_not_active` shows the amber banner and the URL parameter disappears
- [ ] Open `/login?error=session_expired` shows the blue info banner
- [ ] Trigger an inactivity logout (wait 15 minutes, or lower the timeout locally) and confirm the redirect shows the info banner
- [ ] Repeated wrong attempts eventually show the amber "Too many attempts" banner with the button disabled (if your Supabase rate limit triggers it)
- [ ] Turn off the network: network banner appears; form keeps its values
- [ ] Remove the Supabase env var locally: config banner appears
- [ ] Show/Hide toggles the password and announces its state
- [ ] A password manager fills both fields and Sign in works
- [ ] Keyboard only: complete the whole flow without a mouse
- [ ] No horizontal scroll at 320px; card does not overflow
- [ ] No green or indigo brand colors remain
- [ ] `npm run build` and `npm test` pass

## 13. Out of scope (later)

- Forgot-password flow (needs a Supabase email template and a reset page).
- Two-factor authentication for super admins.
- Lockout after N failed attempts enforced by the app (today only Supabase's own rate limits apply).
- Per-lender branding (name and logo from settings) for the white-label setup in `white-label-revenue-share-plan.md`.
