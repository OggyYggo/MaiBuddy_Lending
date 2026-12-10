# Ben's Workspace: Rename to "RB Lending Management"

For Codex. Work on the **`ben` branch only**. Do not change `main`, and do not change what your girlfriend's site shows.

Change: for Ben's workspace, the name **"Mai Lending"** becomes **"RB Lending Management"** on the landing page and on the admin pages.

This builds on `codex-prompt-client-config.md` (per-client settings, with `clients/default/` and `clients/ben/`). Use that structure. If it has not been implemented yet, do that task first, or do both together.

---

## Rules

1. The new name appears **only** when `NEXT_PUBLIC_CLIENT=ben`. With no variable set (the default client), every page must still say "Mai Lending" exactly as it does today.
2. The name comes from `clients/ben/config.ts`. Do not type "RB Lending Management" inside any page or component.
3. Change text only. Do not change routes, form fields, database tables, loan logic, schemas, or migrations.
4. Do not change any user-visible words other than the brand name, unless this file says so.

## Step 1: Set the name in Ben's config

In `clients/ben/config.ts`:

| Field | Value | Used for |
|---|---|---|
| `name` | `RB Lending Management` | Full name: headers, hero, footer, page titles, login heading |
| `shortName` | `RB Lending` | Tight spaces only: mobile header, narrow sidebar, browser tab prefix |

`shortName` is my suggestion for small spaces. If Ben wants the full name everywhere, set `shortName` to the same value as `name`.

Keep the other Ben fields (logo, contact details, registration number, rate) as placeholders until filled in. Do not invent them.

## Step 2: Where the brand name must change

Search the whole repo for `Mai Lending`, `MaiBuddy`, `MaiBuddy Lending`, and `Lending admin`, and list each hit before editing. Replace each with the config value. Expected places:

**Landing page (`app/page.tsx` and any landing components)**
- Header logo text
- Hero or section text that names the business
- FAQ answers that name the business
- Footer copyright line ("© RB Lending Management")
- Meta title and description for `/`

**Application page (`app/apply/page.tsx`)**
- Header logo text
- Any "Mai Lending" mention in helper text

**Calculator (`app/calculator/page.tsx`)**
- Header or page title if it names the business

**Staff sign-in (`app/(auth)/login/page.tsx`)**
- Heading (currently "Mai Lending Admin"): show the full `name`, then the line "Staff sign-in" below it, so it does not read "RB Lending Management Admin". Keep the existing "Sign in to your account" text if the page still uses it.

**Admin pages (`app/(admin)/...`, `components/admin/...`)**
- Sidebar or top bar brand block: the brand line shows `shortName` if the space is narrow, otherwise `name`; the small subtitle ("Lending admin" or similar) stays as it is
- Page titles (browser tab): `Dashboard | RB Lending Management`, `Applications | RB Lending Management`, and so on, built from `clientConfig.name`
- Any alert, confirmation or empty-state text that names the business
- Printed or exported output (reports, receipts, PDFs, CSV headers) if any contain the name

**Global**
- `app/layout.tsx` metadata: default title uses the config name
- Open Graph or manifest files, if present (`public/`, `app/manifest.*`)
- Email or notification text, if any exists

## Step 3: Logo mark

The designs show a small blue square with a coin icon next to the name. Keep that for now. Do **not** create a new logo. When Ben provides one, he puts it in `public/clients/ben/logo.svg` and sets `logoPath` in his config.

## Step 4: Tests and checks

1. Jest: a test that loads the `ben` config and asserts `name === 'RB Lending Management'`; a test that the default config still says "Mai Lending".
2. Build with `NEXT_PUBLIC_CLIENT=ben` and run a search of the built output and rendered pages (landing, apply, calculator, login, dashboard, applications, loans, payments, borrowers, reports, settings): no occurrence of `Mai Lending` or `MaiBuddy` may remain. Show the command and its empty result.
3. Build with no variable: the same pages still say "Mai Lending" and look the same as before.
4. `npm test`, `npm run lint`, `npm run build` pass.
5. Report every file changed and confirm no migration, engine, schema or API route changed.

## Step 5: Deploy (you)

1. Commit on the `ben` branch and push (`git push`).
2. In Ben's Vercel project, check that `NEXT_PUBLIC_CLIENT=ben` is set and that Production Branch is `ben`. Redeploy.
3. Open Ben's site and check: landing page header, footer and browser tab; the sign-in page; the admin sidebar and page titles. All should say "RB Lending Management".
4. Open your girlfriend's site and confirm it still says "Mai Lending".

## Do not

- Merge `ben` into `main`. That would put Ben's name on your girlfriend's site.
- Put the name in more than one place by hand. It lives in `clients/ben/config.ts` only.
- Edit the design canvas names: the design boards are shared mockups and still say "Mai Lending".
