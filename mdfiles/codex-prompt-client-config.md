# Codex Prompt: Per-Client Settings and the "Ben" Folder

Paste everything under "The prompt" into Codex, in the lending app repo, on a new branch `feature/client-config`.

## Before you start (you, not Codex)

1. Commit and push everything on `main`. Make sure `.env.local` is not committed.
2. `git checkout -b feature/client-config`.
3. Fill in Ben's real business details in the table at the end of this file, or leave the `[add ...]` placeholders. Codex must not invent them.
4. Do not run anything against your girlfriend's live database while testing. Use a local `.env.local` that points at a test project.

---

## The prompt

**Goal.** Make the app brandable per client without changing any logic, so the same codebase can run for different lenders. Create a folder for the client named **Ben**. Your girlfriend's current look and behavior must stay exactly the same by default.

**Hard rules**
1. Do not change `lib/loan/engine.ts` (its function signatures or math), `publicLoanApplicationSchema`, `/api/public-applications`, the Supabase migrations, RLS, or any payment or schedule logic.
2. The default client (no environment variable set) must produce the same UI, text and numbers as today. Compare before and after.
3. Client folders contain only non-secret branding and contact information. Never put keys, passwords, tokens or borrower data in them. Secrets stay in environment variables.
4. Do not invent Ben's details. Use the placeholders in `clients/ben/config.ts` exactly as given and make production builds fail if any placeholder remains (see step 5).
5. Do not rename routes, database tables, or form field names.

**Steps**

1. **Find every hard-coded brand or rate value.** Search the whole repo (`app/`, `components/`, `lib/`, `utils/`, `public/`, emails or PDFs if any) for: `Mai Lending`, `MaiBuddy`, `MaiBuddy Lending`, `Lending admin`, the contact details, registration number placeholders, and the rate constants (`STANDARD_MONTHLY_RATE`, `0.05`, `5%`, `5% per month`). List each file and line in your reply before changing anything.

2. **Create the config loader.**
   - `clients/default/config.ts`: the current values exactly as they appear today (business name "Mai Lending" or whatever each place shows now, tagline, contact info, rate 0.05).
   - `clients/ben/config.ts`: same shape, with the values from Ben's table below.
   - `clients/ben/README.md`: a short setup checklist for Ben's deployment (environment variables to set, where to put the logo, how to run the checks).
   - `clients/ben/.env.example`: variable names only, no values.
   - `lib/client-config.ts`: reads `process.env.NEXT_PUBLIC_CLIENT` (default `default`), picks the matching config, validates it with Zod 4, and exports a typed `clientConfig`. An unknown client name must throw a clear error at build time; do not silently fall back.
   - Config shape: `id`, `name`, `shortName`, `tagline`, `logoPath`, `registrationNo`, `contact` (`phone`, `email`, `address`), `domain`, `defaultMonthlyRate` (number, 0 to 1), `legal` (`termsUrl`, `privacyUrl`, `disclosureUrl`), `supportContact`.
   - Put logo files in `public/clients/<id>/logo.svg`, because Next serves only `public/`. The config stores the path.

3. **Use the config everywhere.** Replace the hard-coded values found in step 1 with `clientConfig` values: landing page header, hero, footer and FAQ copy, application page header, login page and any sign-in brand text, admin sidebar brand block, browser tab title and metadata in `app/layout.tsx`, favicon alt text, and any text that says "5%".
   - For the rate: `defaultMonthlyRate` feeds only the public calculator, the application estimate, and the default value offered when staff create a new loan. Do **not** change how existing loans are calculated; they must keep using the rate stored on the loan. If new loans currently take the rate from a constant, change that constant to read `clientConfig.defaultMonthlyRate` and report exactly where.
   - Percent text must be derived from the number (`0.05` gives "5%"), never typed.

4. **Brand tokens stay shared.** Do not add per-client colors in this task. The blue theme stays the same for every client.

5. **Production guard.** Add `scripts/check-client.mjs` and the npm script `check:client`. It loads the selected client config and exits with an error if, in a production build, the client is not `default` and any field still contains `[add` (the placeholder marker) or is empty. Run it automatically before `next build` through the `prebuild` script.

6. **Tests.**
   - Jest tests for `lib/client-config.ts`: default is chosen when the variable is unset; `ben` is chosen when set; an unknown value throws; invalid values (rate above 1, empty name) fail validation.
   - A test that the default config's values match the strings currently in the UI, so a later edit cannot silently change her site.

7. **Verify and report.**
   - `npm test`, `npm run lint`, `npm run build` all pass with no variable set.
   - Build with `NEXT_PUBLIC_CLIENT=ben` locally (with placeholders filled in a temp copy) and show: no occurrence of "Mai Lending" or "MaiBuddy" remains in rendered pages of the landing page, apply page, login page, and admin shell. Provide the grep command and its empty output.
   - Show a before and after of the default build: page titles and key strings unchanged.
   - List every file changed. Confirm no migration, engine, schema or API route changed.

**Do not** deploy, push to `main`, run migrations, or connect to any real Supabase project.

---

## Ben's details (fill in, or leave the placeholders)

| Field | Value |
|---|---|
| id | `ben` |
| name | `[add business name]` |
| shortName | `[add short name]` |
| tagline | `[add tagline]` |
| logoPath | `/clients/ben/logo.svg` (put the file in `public/clients/ben/`) |
| registrationNo | `[add registration number]` |
| contact.phone | `[add phone]` |
| contact.email | `[add email]` |
| contact.address | `[add address]` |
| domain | `[add domain]` |
| defaultMonthlyRate | `[add rate, for example 0.05]` |
| legal.termsUrl, privacyUrl, disclosureUrl | `[add]` |

## After Codex finishes (you)

1. Read the diff. Check that nothing outside UI text, config and the rate constant changed.
2. Push the branch and open the preview deployment. Confirm your girlfriend's site looks the same on the preview (it uses the default client).
3. Merge to `main` only after that.
4. In Ben's hosting project, set `NEXT_PUBLIC_CLIENT=ben` plus his own Supabase keys, then deploy.

## Notes

- The `clients/ben/` folder is stored in the same repo that your girlfriend's site deploys from, so it must hold only public branding, which is harmless. Put nothing private in it.
- If you add a third lender later, copy `clients/ben/` to `clients/<name>/` and register it in `lib/client-config.ts`.
- Ben's revenue-share (0.5%) settings do not belong in this folder. They live in your developer console, not in the lender's copy.
