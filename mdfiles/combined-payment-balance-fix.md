# Fix: "Principal + Interest" Payments Reduce the Running Balance Too Much

Project: MaiBuddy Lending
Status: Draft for developer review
Last updated: 2026-11-15
Related: `partial-payments-spec.md` (schedule recalculation, payment allocation order)

## 1. Problem

When an admin records a payment with the type **Principal + Interest**, the system adds the principal and interest together and subtracts the **total** from the loan's running balance.

Only the **principal** part of a payment should reduce the running balance (principal outstanding). The interest part pays for the cost of the loan; it does not reduce what was borrowed.

### Example

Loan: ₱10,000 principal outstanding, 5% per month, ₱500 interest due this month. The borrower pays ₱2,000 as Principal + Interest.

| | Current (wrong) | Correct |
| --- | --- | --- |
| Interest part | ₱500 subtracted from balance | ₱500 pays the interest only |
| Principal part | ₱1,500 subtracted from balance | ₱1,500 subtracted from balance |
| Running balance (principal outstanding) | ₱8,000.00 | **₱8,500.00** |
| Next month's interest (5%) | ₱400.00 | **₱425.00** |

### Why it matters

- The borrower's balance is understated by every interest payment made this way.
- Next month's interest is calculated on the understated balance, so the borrower is charged too little. Here: ₱25.00 in one month, growing over the life of the loan.
- Dashboard totals (outstanding principal, interest earned, portfolio figures) and reports are wrong.
- Payoff quotes are wrong, so a borrower could pay off for less than they owe.
- The ledger no longer reconciles with what was actually collected.

## 2. Required behavior

1. A payment is split into **three parts**: penalty, interest, principal. The three parts must add up exactly to the payment amount.
2. Only the **principal part** reduces `principal_outstanding` (the running balance).
3. The interest part reduces `interest_outstanding`. The penalty part reduces `penalty_outstanding`.
4. Paying only interest never changes principal outstanding.
5. The split is calculated by the system using the standard order (penalty, then arrears, then current interest, then principal), unless an admin overrides it with a reason.

## 3. Likely cause (to confirm in the code)

Check the payment-posting database function in `supabase/migrations/`. The likely defect is that it subtracts the full payment amount, for example:

```sql
-- wrong: subtracts the whole amount, whatever the payment type
update loans
set balance = balance - p_amount
where id = p_loan_id;
```

Also check whether interest is ever added to the running balance. If the ledger or loan balance only starts at the principal and no "interest charged" entry is posted each month, then any payment that includes interest subtracts money that was never added, which also pushes the balance too low. See section 5.4.

Confirm both points before changing code, and note which migration introduced them.

## 4. Fix design

### 4.1 Payments store the three parts

Add columns to `payments` (names can be adapted to the current schema):

```sql
alter table payments
  add column penalty_paid   numeric(14,2) not null default 0,
  add column interest_paid  numeric(14,2) not null default 0,
  add column principal_paid numeric(14,2) not null default 0,
  add constraint payment_parts_sum
    check (penalty_paid + interest_paid + principal_paid = amount),
  add constraint payment_parts_nonneg
    check (penalty_paid >= 0 and interest_paid >= 0 and principal_paid >= 0);
```

For pending payments the parts are the proposed split; they become final when the payment is posted.

### 4.2 Allocation on posting

In `record_payment`, inside the same transaction:

1. Lock the loan row.
2. Read what is owed: `penalty_outstanding`, `interest_outstanding` (arrears + current interest due), `principal_outstanding`.
3. Allocate in this order, each part limited by what is owed:
   - `penalty_paid = min(amount, penalty_outstanding)`
   - `interest_paid = min(amount - penalty_paid, interest_outstanding)`
   - `principal_paid = min(amount - penalty_paid - interest_paid, principal_outstanding)`
4. If the three parts do not add up to `amount` (the payment is more than the total owed), reject the payment with a clear message, or follow the overpayment rule once it is decided.
5. Write one ledger entry per non-zero part.
6. Update the loan:

```sql
update loans
set principal_outstanding = principal_outstanding - v_principal_paid,
    interest_outstanding  = interest_outstanding  - v_interest_paid,
    penalty_outstanding   = penalty_outstanding   - v_penalty_paid
where id = p_loan_id;
-- never: principal_outstanding - p_amount
```

7. Update the schedule and recalculate if needed (see `partial-payments-spec.md`, section 6).
8. Write an audit log row with the split and the balances before and after.
9. Mark the payment confirmed.

### 4.3 Admin override

If staff must set the split by hand (for example, the borrower says "this is for principal"), allow an override that requires a reason and is audit-logged. The same constraints apply: the parts add up to the amount, and no part exceeds what is owed in its category. Overrides that put money on principal while interest is unpaid should need admin approval.

### 4.4 Payment form

- Staff enter one **amount** and the **method, reference and received date**.
- Replace the payment-type dropdown (principal, interest, penalty, principal + interest) with an automatic split.
- Show a preview before posting, and a confirmation dialog:

```text
Payment ₱2,000.00 will be applied as:
  Penalty      ₱0.00
  Interest     ₱500.00
  Principal    ₱1,500.00
Principal outstanding after: ₱8,500.00
```

- If an override is used, show "Manual split" and the reason in the payment record.

### 4.5 Ledger and balances

- Write one ledger entry per part: `payment_penalty`, `payment_interest`, `payment_principal`.
- Make the ledger's "balance after" column show **one clearly named balance**. Recommended: principal outstanding. Show interest outstanding and penalty outstanding in separate columns or on the loan summary.
- Post an `interest_charge` ledger entry on each due date (rate × opening principal), so interest owed is tracked and an interest payment reduces something that was actually added. This is part of the main spec (section 8.2 of `partial-payments-spec.md`).

### 4.6 Rules enforced in the database

- `interest_paid` cannot exceed `interest_outstanding`.
- `principal_paid` cannot exceed `principal_outstanding`.
- `penalty_paid` cannot exceed `penalty_outstanding`.
- The three parts add up to the payment amount.
- A confirmed payment's parts cannot be edited; corrections are made with a reversal or adjustment entry, never by editing a ledger row.

## 5. Test cases

All use a ₱10,000 loan, 5% per month, ₱500 interest due this month, no penalties or arrears unless stated. Values below are exact and should be asserted.

| ID | Scenario | Expected split | Principal outstanding after | Interest outstanding after |
| --- | --- | --- | --- | --- |
| P1 | Pays ₱2,000 | Penalty 0, interest 500, principal 1,500 | ₱8,500.00 | ₱0.00 |
| P2 | Pays exactly ₱500 (interest only) | Penalty 0, interest 500, principal 0 | ₱10,000.00 (unchanged) | ₱0.00 |
| P3 | Pays ₱300 (less than interest) | Penalty 0, interest 300, principal 0 | ₱10,000.00 (unchanged) | ₱200.00 (arrears) |
| P4 | Pays ₱2,000 with ₱100 penalty outstanding | Penalty 100, interest 500, principal 1,400 | ₱8,600.00 | ₱0.00 |
| P5 | Pays ₱500 on an installment where the period interest is ₱500 and arrears of ₱200 exist (total interest owed ₱700) | Interest 500 (arrears first, then current), principal 0 | ₱10,000.00 | ₱200.00 |
| P6 | Pays more than the total owed (for example ₱11,000 when the total owed is ₱10,500) | Rejected or handled by the overpayment rule; never makes principal negative | Unchanged on reject | Unchanged on reject |
| P7 | Next month's interest after P1 | Interest charged on ₱8,500.00 | | 5% × 8,500 = **₱425.00** |
| P8 | Void a pending payment | No ledger entries; balances unchanged | Unchanged | Unchanged |
| P9 | Reverse a posted payment (P1) | Reversal entries restore balances | ₱10,000.00 | ₱500.00 |

### Invariants (must hold after every payment)

- `principal_outstanding = principal disbursed − sum of principal_paid on confirmed payments`
- `interest_outstanding = sum of interest charged − sum of interest_paid`
- `penalty_outstanding = sum of penalties charged − sum of penalty_paid − sum of penalties waived`
- For every confirmed payment: `penalty_paid + interest_paid + principal_paid = amount`
- Replaying the full ledger for a loan reproduces the stored balances exactly.
- A payment with `principal_paid = 0` never changes `principal_outstanding`.

### Other tests

- A failure halfway through posting leaves no partial ledger entries or balance changes.
- Two payments posted at the same time on one loan do not corrupt the balance (row lock).
- The preview in the form equals the amounts actually posted.

## 6. Cleaning up existing data

Some loans already have balances that are too low. Treat this as a controlled correction, not a quick script.

### 6.1 Back up first

Take a database backup and rehearse the whole procedure on a copy of production.

### 6.2 Find the affected payments

Sketch (adapt names to the real schema):

```sql
select p.id, p.loan_id, p.amount, p.payment_type, p.received_at
from payments p
where p.status = 'confirmed'
  and p.payment_type in ('principal_and_interest')   -- adapt to the real value(s)
order by p.loan_id, p.received_at;
```

Also check payments of type interest-only or penalty-only: if the posting function subtracts the whole amount from the balance, those are affected too.

### 6.3 Recompute the correct split

For each affected payment, work out what it should have been using the rule in section 4.2: penalty owed, then interest owed at that date, then principal. Use the interest charged for the period (from the schedule or recalculated as 5% of the opening principal at that time).

### 6.4 Recompute each loan's correct balance

Rebuild each loan's balances from its disbursement and the corrected splits, then compare with the stored values. Produce a report per loan: stored balance, corrected balance, difference.

### 6.5 Decide about interest already charged

Interest in later periods was charged on a balance that was too low. For each loan decide, as a business decision, whether to:

- correct the interest owed going forward only, or
- also charge the difference for past periods (this changes what borrowers owe and may need to be explained to them).

Record the decision.

### 6.6 Apply corrections safely

- Make corrections with **adjustment entries** that carry a reason, an admin approval and a link to the payment, not by editing or deleting ledger rows or payments.
- Recalculate each loan's schedule after the correction (`regenerate_schedule`, see the main spec).
- Keep the report as a record of what was changed.

### 6.7 Verify

- Run the invariants in section 5 for every loan.
- Dashboard figures (outstanding principal, interest earned, overdue) equal totals computed directly from the ledger.
- Spot-check several borrowers' statements by hand.

## 7. Rollout

1. Fix and test the posting function on a copy of the database.
2. Deploy the new payment form (automatic split with preview) and the new function together.
3. Run the cleanup in section 6 on staging, review the report, then on production.
4. Until the fix is live, ask staff to record interest and principal as **separate payments**, or avoid the combined type, so more wrong entries are not created.
5. Add the test cases to the automated test suite so this cannot return.

## 8. Decisions needed from the owner

| Question | Recommended default |
| --- | --- |
| Should staff ever set the split manually? | Yes, as an override with a required reason, admin approval if it skips unpaid interest |
| What happens if a payment is larger than the total owed? | Reject it, or apply the overpayment rule (lower remaining installments, keep term) |
| Past interest charged on the wrong balance: correct going forward only, or recover past differences? | Owner decision; document it per loan |
| Which balance does the ledger's "balance after" show? | Principal outstanding, with interest and penalty outstanding shown separately |
