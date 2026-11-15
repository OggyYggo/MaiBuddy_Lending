# Spec: Partial, Late and Missed Payments (Schedule Recalculation)

Project: MaiBuddy Lending
Status: Draft for developer review. Rules marked **[OPEN]** need the owner's decision; each has a recommended default.
Last updated: 2026-11-15

## 1. Problem

Borrowers sometimes cannot pay the full monthly due (Principal Due + Interest Due = Total Monthly Due) because of circumstances or lack of funds. The loan is 5% per month, diminishing balance, so when less principal is paid than planned:

- the principal outstanding is higher than the schedule assumed,
- the next month's interest is therefore higher, and
- Principal Due, Interest Due and Total Monthly Due for the remaining months no longer match the original schedule.

Today the Schedule view shows only the current rows, so staff and borrowers cannot see what changed or why. This spec defines how the system must calculate, store and display the changed amounts.

## 2. Core principle

**The loan's actual balances are the truth. The schedule is a projection that is recalculated when reality differs from it.**

1. **Interest** for each period = monthly rate × principal outstanding at the start of that period (default; see decision D2).
2. **Unpaid interest becomes arrears.** It stays due, is tracked separately, and is **never added to principal** and never earns interest.
3. **Payments are applied in this order:** penalties, then arrears (oldest first), then current interest, then principal.
4. **The original schedule is frozen.** It is never edited. Recalculation creates a new schedule version.
5. **Everything is explainable.** Every recalculation records what triggered it, who triggered it, and the before and after figures.

## 3. Definitions

| Term | Meaning |
| --- | --- |
| Original schedule | Version 1, created at loan creation. Read-only forever. |
| Current schedule | The latest version. Shows what is expected from today on. |
| Period | The month ending on an installment's due date. |
| Opening principal | Principal outstanding at the start of a period (after payments applied up to the previous due date). |
| Interest charge | Posted on each due date: rate × opening principal. Written to the ledger as a charge. |
| Arrears | Interest and penalties charged but not yet paid. |
| Principal shortfall | Principal planned for past installments but not yet paid. It stays inside the principal outstanding, which is why future interest rises. |
| Recalculation | Regenerating future installments from the current principal outstanding and remaining term. |

## 4. Business rules (defaults)

| ID | Rule | Default | Status |
| --- | --- | --- | --- |
| D1 | After a short payment, what changes? | **Mode A: keep the term, recalculate the remaining installments** from principal outstanding. An admin may choose **Mode B: extend the term** (keep the installment amount) as a recorded exception with a reason. | **[OPEN]** confirm |
| D2 | When does interest accrue? | **Monthly, on the principal outstanding at the start of each period.** Days paid late do not add interest; lateness is handled by the penalty. Alternative: daily accrual at rate ÷ 30 per day. | **[OPEN]** confirm |
| D3 | Late penalty | Grace days: **[to be set]**. Amount: **[to be set]** (fixed or percent of the overdue installment). Charged once per overdue installment. Penalties never earn interest. Check local legal limits on penalties and total charges. | **[OPEN]** |
| D4 | Minimum acceptable payment | A payment must cover at least the current interest charge. Anything lower needs approval from a second staff member and a reason. | **[OPEN]** |
| D5 | Overpayment | Applied to principal; remaining installments are recalculated (Mode A) so the term does not change. | **[OPEN]** confirm |
| D6 | Rounding | Round to the centavo at every step, half up. The last installment absorbs leftover cents. | Fixed |
| D7 | Past maturity | If principal is still outstanding after the last due date, monthly interest charges and penalties continue each month and the loan stays overdue until paid. | **[OPEN]** confirm |

All of D1 to D5 and D7 must be stored in the `settings` table (and per loan where noted), not hard-coded, so they can change without a release and, later, differ per business if the product becomes multi-tenant.

## 5. Payment application

When a payment is posted:

1. Apply to **penalties** outstanding (oldest first).
2. Apply to **arrears** (oldest first).
3. Apply to the **current interest** due.
4. Apply the rest to **principal**.

Notes:

- The staff-chosen "payment type" (principal, interest, penalty) should become an optional override with a required reason. The default is automatic allocation in the order above. Every override is audit-logged.
- A payment larger than the amount due on the current installment is allowed. It reduces principal (see D5).
- A payment that covers several installments is allocated installment by installment, oldest first.

## 6. Recalculation

### 6.1 When it runs

Run `regenerate_schedule` inside the same database transaction as payment posting when, after allocation, any of these is true:

- principal paid differs from the principal planned in the current schedule for the installments due so far;
- arrears or penalties exist;
- a posted payment is reversed or a backdated payment is posted;
- an admin records an extension or restructure.

If a payment matches the schedule exactly, no new version is created.

### 6.2 Inputs

`loan_id`, `as_of` date, `mode` (A or B), `reason`, `actor`, and the trigger reference (payment id or loan event id).

### 6.3 Mode A: keep the term (default)

Let `P` = principal outstanding, `n` = number of future installments, `r` = monthly rate.

| Repayment style | Remaining installments |
| --- | --- |
| Equal payment | `PMT = P × r / (1 − (1 + r)^−n)`; interest each month = `r × opening principal`; principal = `PMT − interest`. |
| Equal principal | Principal per installment = `P / n`; interest each month = `r × opening principal`. |
| Lump sum | Interest each month = `r × principal outstanding`; principal due at maturity. A partial principal payment lowers the principal outstanding. |

Arrears are shown as **due now**, separate from the recalculated installments.

### 6.3b Mode B: extend the term

Keep the installment amount from the original schedule (equal payment: original PMT; equal principal: original principal portion), and add installments until principal reaches zero. The final installment is smaller. Requires admin role, a reason and a recorded loan event.

### 6.3c Not recommended

Keeping both the original payment and the original term makes the last installment absorb the entire shortfall and can become very large. Do not offer this by default.

### 6.4 Output

A new schedule version containing future installments with: installment number, due date, planned principal, planned interest, planned total. The previous version is kept, marked superseded, and never edited.

## 7. Worked examples and required test cases

All examples: ₱10,000 loan, 6 months, 5% per month, equal payment unless stated, due dates monthly, payments made on the due date. Original payment: **₱1,970.17**; original total interest: **₱1,821.05**.

### T1: Baseline (pays in full every month)

No new schedule version is created. Total interest ₱1,821.05. Balance reaches ₱0.00 after month 6.

### T2: Pays ₱800 in month 1 (more than the ₱500 interest)

Month 1: interest ₱500.00, principal ₱300.00. Principal outstanding ₱9,700.00 (the original schedule expected ₱8,529.83). No arrears.

Mode A, recalculated 5 installments (new PMT ₱2,240.46):

| Month | Interest | Principal | Total due | Balance after |
| --- | --- | --- | --- | --- |
| 2 | 485.00 | 1,755.46 | 2,240.46 | 7,944.54 |
| 3 | 397.23 | 1,843.23 | 2,240.46 | 6,101.32 |
| 4 | 305.07 | 1,935.39 | 2,240.46 | 4,165.93 |
| 5 | 208.30 | 2,032.16 | 2,240.46 | 2,133.77 |
| 6 | 106.69 | 2,133.77 | 2,240.46 | 0.00 |

Total interest: ₱2,002.29.

### T3: Pays ₱300 in month 1 (less than the ₱500 interest)

Month 1: ₱300.00 to interest, ₱200.00 interest becomes arrears. Principal outstanding stays ₱10,000.00.

Mode A, recalculated 5 installments (new PMT ₱2,309.75):

| Month | Interest | Principal | Installment | Arrears due | Total due now | Balance after |
| --- | --- | --- | --- | --- | --- | --- |
| 2 | 500.00 | 1,809.75 | 2,309.75 | 200.00 | 2,509.75 | 8,190.25 |
| 3 | 409.51 | 1,900.24 | 2,309.75 | 0 | 2,309.75 | 6,290.01 |
| 4 | 314.50 | 1,995.25 | 2,309.75 | 0 | 2,309.75 | 4,294.76 |
| 5 | 214.74 | 2,095.01 | 2,309.75 | 0 | 2,309.75 | 2,199.75 |
| 6 | 109.99 | 2,199.75 | 2,309.75 | 0 | 2,309.75 | 0.00 |

Total interest: ₱2,048.74. Arrears are not compounded: month 2 interest is 5% of ₱10,000, not of ₱10,200.

### T4: Pays nothing in month 1

Month 1: ₱500.00 interest charged and unpaid, so arrears ₱500.00. Principal outstanding ₱10,000.00. Installments 2 to 6 are the same as T3. Month 2 total due: ₱2,309.75 + ₱500.00 arrears = **₱2,809.75**. Total interest: ₱2,048.74. A late penalty applies per D3 once the grace period passes.

### T5: Extension (Mode B), pays ₱800 in month 1, installment stays ₱1,970.17

| Month | Interest | Principal | Total due | Balance after |
| --- | --- | --- | --- | --- |
| 2 | 485.00 | 1,485.17 | 1,970.17 | 8,214.83 |
| 3 | 410.74 | 1,559.43 | 1,970.17 | 6,655.40 |
| 4 | 332.77 | 1,637.40 | 1,970.17 | 5,018.00 |
| 5 | 250.90 | 1,719.27 | 1,970.17 | 3,298.73 |
| 6 | 164.94 | 1,805.23 | 1,970.17 | 1,493.50 |
| 7 | 74.68 | 1,493.50 | 1,568.18 | 0.00 |

The loan runs 7 months instead of 6. Requires an admin-recorded extension.

### T6: Equal principal style, pays ₱1,000 in month 1

Original month 1 payment was ₱2,166.67 (principal ₱1,666.67 + interest ₱500.00). Paid ₱1,000: interest ₱500.00, principal ₱500.00. Principal outstanding ₱9,500.00. Mode A: principal per installment = ₱9,500 ÷ 5 = ₱1,900.00.

| Month | Interest | Principal | Total due | Balance after |
| --- | --- | --- | --- | --- |
| 2 | 475.00 | 1,900.00 | 2,375.00 | 7,600.00 |
| 3 | 380.00 | 1,900.00 | 2,280.00 | 5,700.00 |
| 4 | 285.00 | 1,900.00 | 2,185.00 | 3,800.00 |
| 5 | 190.00 | 1,900.00 | 2,090.00 | 1,900.00 |
| 6 | 95.00 | 1,900.00 | 1,995.00 | 0.00 |

Total interest: ₱1,925.00.

### T7 to T12: Behavior tests (compute expected values with the engine, then freeze them)

| ID | Scenario | Must be true |
| --- | --- | --- |
| T7 | Overpayment (for example ₱5,000 in month 1) | Excess goes to principal; remaining installments recalculated; term unchanged under D5. |
| T8 | One payment covering two installments | Allocated oldest first; both installments marked paid; no arrears. |
| T9 | Payment posted late (after due date, after grace) | Penalty charged per D3; allocated penalty first; no extra interest under D2 default. |
| T10 | Posted payment voided or reversed | Reversal ledger entries created (original rows untouched); schedule returns to the correct prior state through a new version; balances equal those without the payment. |
| T11 | Backdated payment (received date earlier than other posted payments) | Allocation and schedule recalculated from the received date; totals reconcile. |
| T12 | Principal outstanding after last due date | Monthly interest and penalty continue per D7; loan stays overdue; payoff quote stays correct. |

### Invariants (must hold after every operation)

- `principal_outstanding = disbursed principal − principal paid`
- `interest_outstanding = interest charged − interest paid`
- `penalty_outstanding = penalties charged − penalties paid − penalties waived`
- Replaying the full ledger for a loan reproduces the stored balances exactly.
- The original schedule (version 1) is byte-identical before and after any operation.
- Running the nightly charge job twice produces no duplicate charges.

## 8. Data model changes (Supabase)

Adapt names to the current schema; the migrations are authoritative.

### 8.1 Schedule versioning

```sql
-- One row per schedule version
create table schedule_versions (
  id              uuid primary key default gen_random_uuid(),
  loan_id         uuid not null references loans(id),
  version_no      int  not null,
  trigger_type    text not null check (trigger_type in
                    ('original','payment','reversal','backdated_payment',
                     'extension','restructure','settings_change')),
  trigger_ref     uuid,                 -- payment id or loan_events id
  mode            text check (mode in ('A_keep_term','B_extend')),
  reason          text,
  principal_outstanding numeric(14,2) not null,   -- snapshot at creation
  interest_outstanding  numeric(14,2) not null,
  penalty_outstanding   numeric(14,2) not null,
  is_current      boolean not null default true,
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  unique (loan_id, version_no)
);
-- Exactly one current version per loan
create unique index one_current_version on schedule_versions(loan_id) where is_current;

-- Planned installments belong to a version and are immutable once the version is superseded
alter table schedule_items
  add column version_id uuid references schedule_versions(id),
  add column planned_principal numeric(14,2),
  add column planned_interest  numeric(14,2),
  add column planned_total     numeric(14,2);
```

Add a trigger that rejects `update` and `delete` on `schedule_items` and `schedule_versions` rows where the version is not current, and rejects any change to version 1 at all.

### 8.2 Charges in the ledger

Add ledger entry types so arrears can be derived instead of guessed:

| Entry type | Meaning |
| --- | --- |
| `interest_charge` | Posted on each due date: rate × opening principal |
| `penalty_charge` | Late penalty |
| `penalty_waiver` | Admin waiver (reason required) |
| `payment_penalty`, `payment_interest`, `payment_principal` | Allocation of a posted payment |
| `reversal` | Reverses a prior entry; references the original |

A scheduled database job (pg_cron) posts `interest_charge` and `penalty_charge` entries once per due date or overdue period. It must be idempotent (unique key on loan, period, type).

### 8.3 Loan events

```sql
create table loan_events (
  id           uuid primary key default gen_random_uuid(),
  loan_id      uuid not null references loans(id),
  event_type   text not null check (event_type in
                 ('partial_payment','missed_payment','extension',
                  'restructure','penalty_waiver','write_off')),
  reason       text not null,
  details      jsonb,
  requested_by uuid not null,
  approved_by  uuid,
  created_at   timestamptz not null default now()
);
```

### 8.4 Derived view for the UI

A view `loan_current_due` returning, per loan and installment: planned principal, planned interest, past-due principal, past-due interest (arrears), current interest, penalty, total due now, amount paid, outstanding, and status (`paid`, `partial`, `due`, `past_due`).

### 8.5 Settings

Store in `settings` (with defaults from section 4): `recalc_mode_default`, `interest_accrual` (`monthly` | `daily`), `grace_days`, `penalty_type`, `penalty_value`, `min_payment_rule`, `overpayment_rule`, `post_maturity_interest`.

## 9. Database functions

### 9.1 `record_payment(payment_id)` (changes)

Runs in one transaction:

1. Lock the loan row.
2. Validate the payment (pending, loan active, amount > 0, minimum rule D4).
3. Allocate per section 5; write ledger entries.
4. Update installment statuses.
5. If section 6.1 conditions are true, call `regenerate_schedule(...)`.
6. Write an audit log row containing the allocation and the before and after balances.
7. Mark the payment confirmed.

If any step fails, nothing is written.

### 9.2 `regenerate_schedule(loan_id, as_of, mode, reason, actor, trigger_ref)`

1. Lock the loan; read current balances from the ledger.
2. Mark the current version superseded and create the next version with a snapshot of balances.
3. Generate future installments per section 6.3 (or 6.3b).
4. Insert the new `schedule_items`; return the version id.

### 9.3 `reverse_payment(payment_id, reason)`

Writes reversal ledger entries (never deletes), then calls `regenerate_schedule` with `trigger_type = 'reversal'`.

### 9.4 Nightly job

Post due interest and penalty charges (idempotent), mark loans and installments overdue, refresh dashboard figures.

## 10. User interface

### 10.1 Loan page, Schedule tab

Per installment show two groups side by side:

| Original (frozen) | Current |
| --- | --- |
| Principal, Interest, Total | Principal, Interest, Arrears, Penalty, **Total due now**, Paid, Outstanding, Status |

- Status chips: Paid, Partial, Due, Past due.
- A banner when the schedule changed: "Schedule recalculated on {date}. Reason: {reason}. {n} installments updated."
- A **Schedule history** tab listing versions (date, trigger, who, mode, balances before and after) with a view of any past version.

### 10.2 Record Payment form

Before posting, show a preview: "This payment will cover: penalty ₱X, arrears ₱Y, current interest ₱Z, principal ₱W. Principal outstanding after: ₱…. Remaining installments become: ₱… × n." Confirmation dialog before posting. If below the minimum (D4), require a reason and route for approval.

### 10.3 Staff actions

- **Record extension** or **Restructure** (admin only): choose mode, enter reason, preview the new schedule, confirm.
- **Waive penalty** (admin only, reason required).

### 10.4 Statements and receipts

Borrower statement and receipts show the allocation of each payment and the current balance breakdown, plus a note when the schedule was recalculated.

## 11. Permissions and audit

- Loan officer: record payments; cannot choose Mode B, waive penalties, or accept a payment below the minimum without approval.
- Admin: extension, restructure, waiver, minimum-payment approval.
- Maker-checker: the person who requests an extension, restructure, waiver or below-minimum acceptance cannot approve it.
- Every recalculation, loan event, override and reversal writes an audit log row with before and after values.

## 12. Edge cases

- Payment received exactly on the due date versus before: both allocated the same way; extra principal received before the next due date lowers the next period's interest.
- Two payments on the same day: process in received-time order; recalculate once at the end of each posting.
- Final installment: absorbs rounding differences so the balance ends at exactly ₱0.00.
- Loan paid off early: payoff quote = principal outstanding + interest outstanding + penalty outstanding + current period interest (per D2); then status becomes paid and no further charges post.
- Write-off: a loan event with reason; stops charges; principal outstanding moves to the written-off total for reports.
- Voiding a pending payment: no ledger entries exist, so no recalculation.

## 13. Test plan

1. Unit tests for the engine (`lib/loan/engine.ts`): T1 to T12 and the invariants, including rounding on the last installment.
2. Database tests (for example pgTAP) for `record_payment`, `regenerate_schedule`, `reverse_payment` and the immutability triggers. Include a test that a failure halfway leaves no partial writes.
3. Ledger replay test: for every test loan, replay the ledger and compare to stored balances.
4. Idempotency test: run the nightly job twice; no duplicate charges.
5. Role tests: loan officer cannot choose Mode B, waive, or bypass minimum rules; admin can.
6. UI tests: preview figures equal the posted result; Original columns never change.

## 14. Migration and rollout

1. Create `schedule_versions` and backfill **version 1** for existing loans from the current schedule. For loans that already had partial payments, the true original schedule may be unknown; mark those versions "baseline at migration date" and note it in the loan history.
2. Backfill `interest_charge` ledger entries for past due dates so arrears can be derived; reconcile against existing balances and fix differences before enabling.
3. Run in shadow mode first: compute the new schedule for every active loan and compare to the live one, without switching the UI.
4. Enable behind a setting, first for new loans, then for existing ones.
5. Back up the database and rehearse the migration on a copy of production.

## 15. Decisions needed from the owner

| ID | Question | Recommended default |
| --- | --- | --- |
| D1 | Keep term and raise the payment, or extend the term? | Keep term (Mode A); extension only as an admin exception |
| D2 | Interest monthly on opening principal, or daily? | Monthly on opening principal |
| D3 | Grace days and penalty amount? | Owner to set; check legal limits |
| D4 | Minimum payment allowed? | At least the current interest; lower needs approval |
| D5 | Overpayment: shorten or lower installments? | Lower installments, keep term |
| D7 | Charges after the last due date? | Continue monthly interest until paid |

## 16. Out of scope

Borrower-facing portal, online payment gateway, automated SMS reminders, credit scoring, and multi-tenant (SaaS) isolation. The settings in section 8.5 are designed so they can become per-tenant later.
