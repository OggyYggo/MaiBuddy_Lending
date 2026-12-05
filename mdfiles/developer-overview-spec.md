# Developer Overview (Platform Dashboard): Implementation Guide

For Codex. This is the home screen of your developer console: the page you see after signing in to the platform app. It shows what each lender collected, what they owe you (0.5% of payments collected), and which lenders need attention.

Design reference: the "Design" artifact, board 8 (Developer: overview). Style and tokens: `blue-ui-redesign-spec.md`, sections 1 and 5. Business rules and tables: `white-label-revenue-share-plan.md`, sections 4 and 7.

This is a **separate app** (separate Next.js project and Supabase project) from the lending app. It stores only monthly totals per lender, never borrower names, IDs or documents.

---

## 1. Rules

1. Totals only. No borrower data enters the platform project.
2. Fee = round half-up to 2 decimals of `collected x fee_rate`. `fee_rate` is stored per lender in the platform project (default 0.0050) and only the platform owner can change it.
3. `collected` already excludes voided payments and payments on cancelled loans (the lender's copy computes that before reporting). `excluded` is reported separately so you can see what was left out.
4. All money is `numeric(14,2)` in the database and `Decimal` (or integer centavos) in code. Never use floating point for fees.
5. Months are calendar months in Asia/Manila. `period_start` is the first day of the month.
6. Use shadcn components, Recharts, Lucide icons and the blue tokens. No raw hex values.
7. Only platform owners can read any table. RLS on, no public access.

---

## 2. Step 1: Project setup

1. Create a new Next.js project (App Router, Tailwind 4, shadcn) and a new Supabase project. Do not reuse the lending app's Supabase project.
2. Copy the design tokens and Geist font setup from the lending app.
3. Auth: Supabase email and password plus a second factor (TOTP). No sign-up page. Create your owner account manually, then add its user id to `platform_owners`.
4. Routes (group `app/(platform)/`): `/` Overview, `/lenders`, `/lenders/[id]`, `/invoices`, `/health`, `/onboard`, `/audit-log`, `/settings`. This guide builds only `/`; the others can be placeholders linked from the sidebar.

Check: you can sign in, and signing in with a non-owner account is rejected.

## 3. Step 2: Database

```sql
create table platform_owners (user_id uuid primary key references auth.users(id));

create table lenders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_email text,
  domain text,
  status text not null default 'active' check (status in ('active','suspended','ended')),
  fee_rate numeric(6,4) not null default 0.0050,
  api_secret_hash text not null,
  latest_version_seen text,
  started_on date not null default current_date
);

create table lender_monthly_reports (
  id uuid primary key default gen_random_uuid(),
  lender_id uuid not null references lenders(id),
  period_start date not null,
  collected numeric(14,2) not null check (collected >= 0),
  excluded numeric(14,2) not null default 0 check (excluded >= 0),
  active_loans int not null check (active_loans >= 0),
  active_borrowers int not null check (active_borrowers >= 0),
  overdue_amount numeric(14,2) not null default 0,
  app_version text,
  received_at timestamptz not null default now(),
  unique (lender_id, period_start)
);

create table fee_invoices (
  id uuid primary key default gen_random_uuid(),
  lender_id uuid not null references lenders(id),
  period_start date not null,
  basis_amount numeric(14,2) not null,
  fee_rate numeric(6,4) not null,
  fee_amount numeric(14,2) not null,
  status text not null default 'draft' check (status in ('draft','issued','paid','waived')),
  issued_at timestamptz, paid_at timestamptz, paid_reference text,
  unique (lender_id, period_start)
);

create table platform_settings (
  id boolean primary key default true check (id),
  latest_app_version text not null default '1.0.0'
);
insert into platform_settings default values;
```

RLS: enable on all tables. One policy per table: `using (exists (select 1 from platform_owners where user_id = auth.uid()))` for select and write. The ingest endpoint (Step 3) uses the service role key on the server only.

Indexes: `lender_monthly_reports (period_start)`, `fee_invoices (lender_id, period_start)`, `fee_invoices (status)`.

## 4. Step 3: Report ingest (how data arrives)

The Overview reads `lender_monthly_reports`. Build the endpoint before the screen, or seed sample data (Step 9).

`POST /api/reports` (server only):

1. Headers: `x-lender-id`, `x-timestamp`, `x-signature`. Body: `{ period_start, collected, excluded, active_loans, active_borrowers, overdue_amount, app_version }`.
2. Reject if the timestamp is more than 5 minutes old, or the signature (HMAC SHA-256 of `timestamp + "." + rawBody` with the lender's secret) does not match. Store only a hash of the secret, so verify by comparing HMACs using a secret the lender holds and a server-side verifier key derived from it (keep this simple: store the secret encrypted, or store an HMAC key per lender in an environment-protected table; do not store it in plain text).
3. Validate the body with Zod. `period_start` must be the first day of a month and not in the future.
4. Upsert on `(lender_id, period_start)` so a lender can resend a corrected report for the same month. Log every upsert to an audit table.
5. After saving, create or refresh the draft `fee_invoices` row: `fee_amount = round_half_up(collected * lenders.fee_rate, 2)`. Never overwrite an invoice that is `issued`, `paid` or `waived`; instead raise a flag on the Overview (see 7.6).
6. Respond 201 with `{ ok: true }`. Never echo secrets.

Check: a signed test request creates a report and a draft invoice; a bad signature returns 401; a replay older than 5 minutes returns 401.

## 5. Step 4: Data queries for the Overview

Create `lib/overview.ts` with one function, `getOverview(period: Date)`, returning everything the page needs in one server call.

Definitions (use these exactly):

| Card | Definition |
|---|---|
| Fee income, month | Sum of `fee_invoices.fee_amount` for `period_start = month`, status not `waived` |
| Unpaid fees | Sum of `fee_amount` where status in (`draft`, `issued`) for all months up to and including the selected one; helper shows count of those invoices |
| Active lenders | Count of lenders with status `active`; helper "All N reported for {month}" or "N of M reported" |
| Collected across lenders | Sum of `collected` for the month; trend vs the previous month as `(this - prev) / prev` rounded to 0.1%, hidden when `prev` is 0 |
| Active loans | Sum of `active_loans` for the month |
| Active borrowers | Sum of `active_borrowers` for the month |
| Overdue amount | Sum of `overdue_amount` for the month |
| Excluded from fees | Sum of `excluded` for the month |

Fee income chart: for the last 6 months ending at the selected month, sum of non-waived `fee_amount` per month; months with no data are 0.

Collected per lender: for the selected month, `collected` and `fee_amount` per active lender, sorted by `collected` descending.

Needs attention rules (return a list with `lenderId`, `title`, `detail`, `tag`):

| Tag | Rule | Detail text |
|---|---|---|
| Unpaid | Invoice `issued_at` older than 3 days and status `issued` | "Invoice issued N days ago, still unpaid" |
| No report | Selected month is complete and no report exists after the 3rd of the next month | "No report received for {month}" |
| Old version | `app_version` of the latest report differs from `platform_settings.latest_app_version` | "Running vX, latest is vY" |
| Check in | `collected` fell more than 15% vs the previous month | "Collections down N% vs {prev month}" |
| Changed | A report arrived after its invoice was issued with a different `collected` | "Report changed after invoice was issued" |

Check: write unit tests for `getOverview` using a fixed dataset (3 lenders, the sample numbers in section 9) and assert every card value and every attention item.

## 6. Step 5: Layout and shell

Same shell as the admin pages (`blue-ui-redesign-spec.md`, section 5) with these differences:

- Brand subtitle "Developer console".
- Sidebar groups: **Overview** (Overview), **Business** (Lenders, Invoices with a red count of open invoices, Onboard lender), **Monitoring** (Health, Audit log), **System** (Settings). Active item: `--primary-soft` background, `--primary-hover` text.
- Breadcrumb "Platform / Overview".
- Top bar: search, notifications bell, primary button "Add lender" (goes to `/onboard`).
- Footer user card: initials, "You", "Platform owner".
- Below 1024px the sidebar is a drawer.

## 7. Step 6: The Overview page (`app/(platform)/page.tsx`)

Server component that calls `getOverview`, with client islands only for the period select and chart interactions. Read the period from the URL (`?period=2026-10`), default to the latest month that has any report.

### 7.1 Page header

H1 "Platform overview" (24px/700), subtitle "Fees and activity across all lenders. Totals only, no borrower data." Right side: **Period** select (current month, previous months, "Last 6 months" for the chart range only) and an **Export** button (CSV of the selected month: lender, collected, excluded, fee, status). Show the "Sample data" chip only when `NEXT_PUBLIC_SAMPLE_DATA=true`.

### 7.2 KPI row 1 (four cards)

1. **Fee income, {month}**: value in pesos, helper "0.5% of ₱X collected" (use the lenders' actual rate; if rates differ, say "Based on each lender's rate").
2. **Unpaid fees**: value, helper "N invoices open" in amber `--warning`.
3. **Active lenders**: count, helper about reports received.
4. **Collected across lenders**: value, helper with the trend in green `--success` when positive and red `--danger` when negative.

### 7.3 KPI row 2 (four cards)

**Active loans**, **Active borrowers** (helper "Cancelled loans not counted"), **Overdue amount** (value and icon chip in red, helper "Reported by lenders"), **Excluded from fees** (helper "Voided payments and cancelled loans").

Card anatomy: white, 1px `--border`, radius 12px, padding 20px, shadow `0 1px 2px rgba(15,23,42,.04)`; label 14px/500; 36px icon chip (`--primary-soft`, icon `--primary`); value 28px/700; helper 13px. Use one `StatCard` component for all eight.

### 7.4 Charts and lists row

Two-column wrap (`flex-wrap`, min widths 480px and 320px). All cards use the same card style, padding 24px.

**Your fee income** (bar chart, Recharts `BarChart`)
- Last 6 months, one series, bars `--primary`, `radius={[3,3,0,0]}`, value label above each bar (`₱9.4k` format), gridlines `--border`, axis labels 12px `--secondary-foreground`, y-axis ticks formatted `₱5k`, `₱10k`.
- Tooltip with month, fee and collected.
- Accessibility: wrapper `role="img"` with `aria-label` like "Bar chart of monthly fee income, from ₱3,100 in May to ₱9,420 in October", plus a visually hidden table of the same data.

**Collected per lender**
- One row per lender: name, "(fee ₱4,100)" in muted text, amount right-aligned in 600 weight, and a progress bar underneath (track `--muted`, fill `--primary`, width relative to the largest lender, minimum 2% so tiny values stay visible).
- Use shadcn `Progress` with `aria-label` "Collected by {lender}".

**Needs attention**
- Header with a "Health" link to `/health`.
- List items: lender name (600), one-line detail in muted text, amber badge with the tag. Clicking an item opens that lender (`/lenders/[id]`).
- Empty state: check icon and "Nothing needs attention this month."
- Show at most 5 items, then "View all in Health".

### 7.5 Empty and loading states

- No reports yet: friendly empty state with "Add your first lender" and a link to `/onboard`; KPI cards show `₱0` and `0`.
- Loading: skeleton cards with the same dimensions so nothing shifts.
- Error: a `role="alert"` banner "Could not load the overview. Try again."

### 7.6 Changed-after-invoice flag

If a lender resends a report for a month whose invoice is already `issued` or `paid` and `collected` differs, store the difference in `fee_invoices` notes (add a nullable `note text` column) and show the "Changed" item in Needs attention. Do not change the invoice automatically; you decide whether to issue a correction.

## 8. Step 7: Formatting rules

- Pesos: `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })`. Whole pesos on KPI cards, 2 decimals on invoices and the CSV.
- Percent: one decimal, for example `+12.1%`.
- Dates: "Oct 31, 11:02 pm" in Asia/Manila.
- Large numbers use thousands separators and `tabular-nums`.

## 9. Step 8: Sample data for development

Seed (period October 2026, rate 0.5%):

| Lender | Collected | Fee | Invoice status | Version |
|---|---|---|---|---|
| Cebu Quick Lending | ₱820,000 | ₱4,100 | paid | 1.5.0 |
| Dela Cruz Lending | ₱640,000 | ₱3,200 | issued (5 days ago) | 1.5.0 |
| Reyes Micro Loans | ₱424,000 | ₱2,120 | draft | 1.4.2 |

Expected Overview: fee income ₱9,420; unpaid fees ₱5,320 (2 invoices); active lenders 3, all reported; collected ₱1,884,000; attention items: Dela Cruz "Unpaid", Reyes "Old version" (latest 1.5.0).

For the chart, seed fee income for May to September: ₱3,100, ₱4,800, ₱6,200, ₱7,500, ₱8,400.

## 10. Step 9: Accessibility and responsive

- One `<h1>`. KPI cards are a list (`<ul>`) or `section` with headings; values are not read as bare numbers (label and value share a container).
- Focus ring on every control, tab order follows visual order.
- Color is never the only signal: trends include "+" or "-" and an arrow icon; red values also have a text label.
- Contrast: `#64748B` on white 4.76, `#92400E` on `#FFFBEB` 6.84, `#B91C1C` on `#FEF2F2` 5.91.
- Breakpoints: 1280 and up as designed; 1024 to 1279 KPI cards two per row; below 768 one per row, charts keep aspect ratio, sidebar becomes a drawer.

## 11. Acceptance checklist

- [ ] Only platform owners can sign in; a lender admin cannot reach any route or table
- [ ] Seeded data produces exactly the expected values in section 9
- [ ] Fee income uses the stored rate and half-up rounding
- [ ] Waived invoices are excluded from fee income and unpaid fees
- [ ] Needs attention shows each rule's item and nothing else
- [ ] A signed report updates the Overview after refresh; a bad signature does not
- [ ] Period select changes every card, the chart range and the per-lender list
- [ ] Empty, loading and error states exist
- [ ] Charts have text alternatives
- [ ] Works at 390px, 768px and 1280px with no horizontal scroll
- [ ] No borrower personal data exists anywhere in the platform project
- [ ] `npm run build` and `npm test` pass

## 12. Order of work

1. Step 1 project and auth
2. Step 2 database and RLS
3. Step 3 ingest endpoint with tests
4. Step 4 `getOverview` with tests
5. Step 5 shell
6. Step 6 Overview page (KPI row, charts, attention list)
7. Step 8 seed data, then check against section 9
8. Steps 7 and 9 polish, then the acceptance checklist

## 13. Later

- Lenders table and detail page (board 9), invoices page, Health page, onboarding flow with API secret generation, email sending, audit log page.
- Reading lender data directly if you move to the multi-tenant system.
