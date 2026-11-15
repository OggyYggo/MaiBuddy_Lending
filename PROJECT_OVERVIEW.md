# MaiBuddy Lending Project Overview

MaiBuddy Lending is a web application for receiving loan requests and managing borrower records, loan servicing, payments, collections, and operational reporting. This document gives a project level map of the system and the path a request follows from submission through servicing.

For the detailed staff procedures, see [Overall Processes](docs/OVERALL_PROCESSES.md). That guide describes the current borrower and staff workflows, roles, and route map.

## What the system does

- Presents public information and a loan calculator.
- Accepts borrower applications for staff review.
- Gives authenticated staff a workspace to manage borrowers, applications, loans, payments, collections, reports, and audit history.
- Uses stored loan schedules, payment records, and ledger entries to support loan servicing and reconciliation.

An application is a request for review. Approval creates a loan in pending disbursement status; recording disbursement activates it for servicing.

## Main technology

- **Web application:** Next.js App Router, React, and TypeScript.
- **Database and authentication:** Supabase, with database schema, functions, and access policies managed in `supabase/migrations/`.
- **Input validation:** Zod schemas in `lib/validations.ts`.
- **Loan calculations:** Decimal based schedule and allocation helpers in `lib/loan/engine.ts`; database functions handle persistent loan and payment operations.
- **UI and reporting:** Tailwind CSS, Lucide icons, Recharts, and SweetAlert2.

## Request and data flow

```text
Borrower or staff browser
        │
        ▼
Next.js pages and API routes
        │  validate requests; enforce the relevant workflow
        ▼
Supabase authentication and PostgreSQL
        │  policies, constraints, and database functions
        ▼
Borrower, application, loan, schedule, payment, ledger, and audit records
```

The public application endpoint validates the submitted fields, applies a honeypot check, and sends valid submissions to the `submit_public_application` database function. Staff pages use Supabase-backed data and authenticated access. The `proxy.ts` layer refreshes or checks the Supabase session for matching requests; protected admin routes also use the admin layout and staff access rules.

## End-to-end lending process

1. **Explore and estimate:** A visitor reviews the public site and may use the calculator. A calculation is an estimate only and does not create a borrower or loan record.
2. **Apply:** The applicant submits identity/contact information, income, requested amount and term, purpose, repayment style, and consent. Server-side validation runs before the database records the application and returns a reference.
3. **Review:** Staff inspect the application, borrower details, schedule preview, documents, and automated checks. They approve or decline the request; a decline includes a reason.
4. **Create and disburse:** Approval creates a loan and its schedule in pending disbursement status. Staff record the disbursement date to activate the loan.
5. **Service:** Staff record incoming payments as pending items, then post them. Posting updates the applicable schedule and loan balance, creates ledger entries, and confirms the payment. Collections notes support follow-up but do not themselves record money.
6. **Monitor and reconcile:** Dashboard and report views summarize portfolio activity. The loan schedule represents the current repayment plan; payments and ledger entries preserve transaction history.

Supported repayment styles are equal principal, equal payment, and lump sum. Database migrations and functions are authoritative for persistent financial operations; review the applied migrations when investigating behavior that involves payment posting, schedules, or balances.

## Repository map

| Location | Purpose |
| --- | --- |
| `app/` | Public pages, staff workspace pages, and API routes |
| `app/(admin)/` | Authenticated staff screens such as applications, loans, payments, and reports |
| `components/` | Shared UI components |
| `lib/` | Validation, Supabase helpers, shared utilities, and loan calculation helpers |
| `utils/supabase/` | Supabase server, browser, and middleware clients |
| `supabase/migrations/` | Database schema changes, functions, policies, and workflow fixes |
| `supabase/scripts/` | Database maintenance scripts |
| `docs/OVERALL_PROCESSES.md` | Detailed operational workflows and role constraints |
| `mdfiles/lending-system-plan.md` | Lending system planning document |

## Local development

Requirements: Node.js and npm, plus a Supabase project configured for this application.

1. Install dependencies with `npm install`.
2. Set the Supabase environment variables expected by the app. Public client configuration uses the Supabase URL and publishable/anonymous key; the public application API also requires a server-only secret key. Keep secret keys out of client-side variables and source control.
3. Apply the required Supabase migrations to the target database.
4. Start the development server with `npm run dev` and open `http://localhost:3000`.

Available package scripts include `npm run build`, `npm run lint`, and `npm test`. Use the project’s normal review and deployment process before applying database migrations or deploying application changes.

## Important operational boundaries

- Staff-only areas require an active staff account; access depends on configured staff roles.
- Admin settings and sensitive record-management actions have elevated role restrictions.
- Posted payments update financial records and ledger history; pending payments have not yet been posted.
- Loans and their money history are protected from direct deletion to preserve records.
- Keep at least one active super admin. See the bootstrap procedure in [Overall Processes](docs/OVERALL_PROCESSES.md#9-settings-and-audit-history).

