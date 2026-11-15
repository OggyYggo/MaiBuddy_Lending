-- Principal is reduced by principal ledger entries only. Interest and penalty
-- entries leave this balance unchanged, and principal reversals restore it.
-- Do not infer balances from the last ledger row: several parts of one payment
-- can have the same timestamp and carry the same principal balance.

-- Repair principal allocation history written with both scheduled principal
-- rows and a second full unscheduled principal row. The ledger principal amount
-- remains authoritative; allocation rows are used by schedule reversal logic.
DELETE FROM public.payment_schedule_allocations
WHERE schedule_item_id IS NULL AND principal_amount > 0;

INSERT INTO public.payment_schedule_allocations(payment_id, principal_amount)
SELECT p.id, p.principal_allocated - COALESCE(SUM(a.principal_amount), 0)
FROM public.payments p
LEFT JOIN public.payment_schedule_allocations a
  ON a.payment_id = p.id AND a.schedule_item_id IS NOT NULL
WHERE p.status IN ('confirmed', 'reversed')
GROUP BY p.id, p.principal_allocated
HAVING p.principal_allocated > COALESCE(SUM(a.principal_amount), 0);

-- Keep the established posting function's authorization and posting behavior,
-- then enforce exact allocation totals and normalize the allocation rows in the
-- same transaction. Any mismatch raises and rolls the entire posting back.
ALTER FUNCTION public.record_payment(UUID, UUID, NUMERIC, TIMESTAMPTZ)
  RENAME TO record_payment_pre_balance_fix;
REVOKE ALL ON FUNCTION public.record_payment_pre_balance_fix(UUID, UUID, NUMERIC, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_payment(
  p_payment_id UUID,
  p_loan_id UUID,
  p_amount NUMERIC,
  p_received_at TIMESTAMPTZ
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_principal NUMERIC(14,2);
  v_scheduled_principal NUMERIC(14,2);
  v_allocated NUMERIC(14,2);
BEGIN
  PERFORM public.record_payment_pre_balance_fix(
    p_payment_id, p_loan_id, p_amount, p_received_at
  );

  SELECT principal_allocated INTO v_principal
  FROM public.payments WHERE id = p_payment_id AND loan_id = p_loan_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment was not found after posting'; END IF;

  DELETE FROM public.payment_schedule_allocations
  WHERE payment_id = p_payment_id AND schedule_item_id IS NULL AND principal_amount > 0;

  SELECT COALESCE(SUM(principal_amount), 0) INTO v_scheduled_principal
  FROM public.payment_schedule_allocations
  WHERE payment_id = p_payment_id AND schedule_item_id IS NOT NULL;
  IF v_scheduled_principal > v_principal THEN
    RAISE EXCEPTION 'Scheduled principal allocation exceeds the posted principal amount';
  END IF;
  IF v_principal > v_scheduled_principal THEN
    INSERT INTO public.payment_schedule_allocations(payment_id, principal_amount)
    VALUES(p_payment_id, v_principal - v_scheduled_principal);
  END IF;

  SELECT COALESCE(SUM(penalty_amount + interest_amount + principal_amount), 0)
  INTO v_allocated
  FROM public.payment_schedule_allocations
  WHERE payment_id = p_payment_id;
  IF ROUND(v_allocated, 2) <> ROUND(p_amount, 2) THEN
    RAISE EXCEPTION 'Payment exceeds the total amount owed or its allocation is incomplete';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.record_payment(UUID, UUID, NUMERIC, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment(UUID, UUID, NUMERIC, TIMESTAMPTZ) TO authenticated;

CREATE OR REPLACE VIEW public.loan_principal_balances AS
SELECT l.id AS loan_id,
  GREATEST(l.principal - COALESCE(SUM(
    CASE
      WHEN entry.type = 'principal' THEN entry.amount
      WHEN entry.type = 'reversal' AND original.type = 'principal' THEN entry.amount
      ELSE 0
    END
  ), 0), 0) AS principal_outstanding
FROM public.loans l
LEFT JOIN public.ledger_entries entry ON entry.loan_id = l.id
LEFT JOIN public.ledger_entries original ON original.id = entry.reversal_of
GROUP BY l.id, l.principal;

CREATE OR REPLACE VIEW public.v_outstanding_principal AS
SELECT COALESCE(SUM(principal_outstanding), 0) AS total
FROM public.loan_principal_balances
WHERE principal_outstanding > 0;

CREATE OR REPLACE VIEW public.v_overdue_loans AS
SELECT COUNT(*) AS count,
  COALESCE(SUM(balance.principal_outstanding), 0) AS total_amount
FROM public.loan_principal_balances balance
JOIN public.loans l ON l.id = balance.loan_id
WHERE l.status = 'overdue'
  AND EXISTS (
    SELECT 1 FROM public.schedule_items si
    WHERE si.loan_id = l.id AND si.due_date < CURRENT_DATE AND si.status <> 'paid'
  );

CREATE OR REPLACE VIEW public.v_aging_buckets AS
SELECT CASE
    WHEN overdue.days_late BETWEEN 1 AND 30 THEN '1-30 days'
    WHEN overdue.days_late BETWEEN 31 AND 60 THEN '31-60 days'
    WHEN overdue.days_late BETWEEN 61 AND 90 THEN '61-90 days'
    WHEN overdue.days_late > 90 THEN 'Over 90 days'
  END AS bucket,
  COUNT(*) AS loan_count,
  COALESCE(SUM(overdue.principal_outstanding), 0) AS total_amount
FROM (
  SELECT l.id, balance.principal_outstanding,
    (CURRENT_DATE - MIN(si.due_date))::INTEGER AS days_late
  FROM public.loans l
  JOIN public.loan_principal_balances balance ON balance.loan_id = l.id
  JOIN public.schedule_items si ON si.loan_id = l.id
  WHERE l.status = 'overdue' AND si.due_date < CURRENT_DATE AND si.status <> 'paid'
  GROUP BY l.id, balance.principal_outstanding
) overdue
GROUP BY bucket
ORDER BY MIN(overdue.days_late);

CREATE OR REPLACE VIEW public.v_portfolio_at_risk AS
SELECT COALESCE(
  (SELECT SUM(balance.principal_outstanding)
   FROM public.loan_principal_balances balance
   JOIN public.loans l ON l.id = balance.loan_id
   WHERE l.status = 'overdue'
     AND EXISTS (
       SELECT 1 FROM public.schedule_items si
       WHERE si.loan_id = l.id
         AND si.due_date < CURRENT_DATE - INTERVAL '30 days'
         AND si.status <> 'paid'
     )) / NULLIF(
    (SELECT SUM(principal_outstanding)
     FROM public.loan_principal_balances
     WHERE principal_outstanding > 0), 0
  ) * 100, 0
) AS percentage;

REVOKE ALL ON public.loan_principal_balances FROM PUBLIC, anon;
GRANT SELECT ON public.loan_principal_balances TO authenticated;

NOTIFY pgrst, 'reload schema';
