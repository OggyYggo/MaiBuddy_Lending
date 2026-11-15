-- Reallocate early installment payments against the next scheduled interest before principal.
-- This replaces the internal posting routine used by the public atomic wrapper.
CREATE OR REPLACE FUNCTION public.record_payment_pre_balance_fix(
  p_payment_id UUID,
  p_loan_id UUID,
  p_amount NUMERIC,
  p_received_at TIMESTAMPTZ
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_current UUID;
  v_balance NUMERIC(14,2);
  v_remaining NUMERIC(14,2);
  v_penalty NUMERIC(14,2);
  v_penalty_paid NUMERIC(14,2) := 0;
  v_interest_paid NUMERIC(14,2) := 0;
  v_principal_paid NUMERIC(14,2) := 0;
  v_principal_to_allocate NUMERIC(14,2) := 0;
  v_take NUMERIC(14,2);
  v_item RECORD;
  v_schedule_changed BOOLEAN := FALSE;
  v_planned_due_before NUMERIC(14,2) := 0;
  v_interest_due_before NUMERIC(14,2) := 0;
  v_post_maturity_interest NUMERIC(14,2) := 0;
  v_actor UUID := auth.uid();
  v_mode TEXT;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Payment amount must be greater than zero'; END IF;

  SELECT * INTO v_payment FROM public.payments
  WHERE id = p_payment_id AND loan_id = p_loan_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending payment not found for this loan'; END IF;
  IF p_amount <> v_payment.amount THEN RAISE EXCEPTION 'Payment amount does not match the pending payment'; END IF;
  IF v_payment.payment_type <> 'installment'
     AND NULLIF(trim(v_payment.allocation_override_reason), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required for a payment allocation override';
  END IF;

  SELECT * INTO v_loan FROM public.loans WHERE id = p_loan_id FOR UPDATE;
  IF NOT FOUND OR v_loan.status NOT IN ('active', 'overdue') THEN
    RAISE EXCEPTION 'Only active loans can receive payments';
  END IF;
  SELECT id INTO v_current FROM public.schedule_versions WHERE loan_id = p_loan_id AND is_current FOR UPDATE;
  IF v_current IS NULL THEN RAISE EXCEPTION 'Current schedule version is missing'; END IF;

  v_balance := ROUND(GREATEST(v_loan.principal - COALESCE((
    SELECT SUM(amount) FROM public.ledger_entries
    WHERE loan_id = p_loan_id AND type = 'principal'
  ), 0), 0), 2);
  v_remaining := ROUND(p_amount, 2);
  SELECT COALESCE(SUM(GREATEST(principal_due - principal_paid, 0)), 0)
  INTO v_planned_due_before FROM public.schedule_items
  WHERE version_id = v_current AND due_date <= p_received_at::date;

  IF v_payment.payment_type = 'installment' THEN
    SELECT COALESCE(SUM(GREATEST(interest_due - interest_paid, 0)), 0)
    INTO v_interest_due_before
    FROM public.schedule_items
    WHERE version_id = v_current AND due_date <= p_received_at::date;
    SELECT v_interest_due_before + GREATEST(COALESCE((
      SELECT SUM(amount) FROM public.loan_period_charges
      WHERE loan_id = p_loan_id AND charge_type = 'interest_charge'
        AND period_date > COALESCE((SELECT MAX(due_date) FROM public.schedule_items WHERE version_id = v_current), '0001-01-01'::date)
    ), 0) - COALESCE((
      SELECT SUM(a.interest_amount) FROM public.payment_schedule_allocations a
      JOIN public.payments p ON p.id = a.payment_id
      WHERE p.loan_id = p_loan_id AND p.status = 'confirmed' AND a.schedule_item_id IS NULL
    ), 0), 0) INTO v_interest_due_before;
    -- Automatic installment payments include interest on the next unpaid
    -- installment even when the borrower pays before its due date.
    SELECT v_interest_due_before + COALESCE((
      SELECT GREATEST(si.interest_due - si.interest_paid, 0)
      FROM public.schedule_items si
      WHERE si.version_id = v_current AND si.due_date > p_received_at::date
        AND si.interest_paid < si.interest_due
      ORDER BY si.due_date, si.installment_no
      LIMIT 1
    ), 0) INTO v_interest_due_before;

    SELECT COALESCE(SUM(pf.amount), 0) INTO v_penalty
    FROM public.penalties_fees pf
    WHERE pf.loan_id = p_loan_id AND pf.waived_at IS NULL;
    SELECT COALESCE(SUM(le.amount), 0) INTO v_take
    FROM public.ledger_entries le JOIN public.payments p ON p.id = le.payment_id
    WHERE le.loan_id = p_loan_id AND le.type = 'penalty' AND p.status = 'confirmed';
    v_penalty := GREATEST(v_penalty - v_take, 0);
    v_take := LEAST(v_remaining, v_penalty);
    IF v_take > 0 THEN
      v_penalty_paid := v_take;
      v_remaining := v_remaining - v_take;
      INSERT INTO public.payment_schedule_allocations(payment_id, penalty_amount)
      VALUES(p_payment_id, v_take);
    END IF;

    FOR v_item IN
      SELECT id, interest_due, interest_paid FROM public.schedule_items
      WHERE version_id = v_current AND due_date <= p_received_at::date
        AND interest_paid < interest_due
      ORDER BY due_date, installment_no FOR UPDATE
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_take := LEAST(v_remaining, GREATEST(v_item.interest_due - v_item.interest_paid, 0));
      UPDATE public.schedule_items SET interest_paid = interest_paid + v_take,
        status = CASE WHEN principal_paid >= principal_due AND interest_paid + v_take >= interest_due
          THEN 'paid' ELSE 'partial' END WHERE id = v_item.id;
      v_interest_paid := v_interest_paid + v_take;
      v_remaining := v_remaining - v_take;
      INSERT INTO public.payment_schedule_allocations(payment_id, schedule_item_id, interest_amount)
      VALUES(p_payment_id, v_item.id, v_take);
    END LOOP;

    -- After clearing overdue interest, apply payment to the current upcoming
    -- installment's interest before reducing principal.
    IF v_remaining > 0 THEN
      SELECT id, interest_due, interest_paid INTO v_item
      FROM public.schedule_items
      WHERE version_id = v_current AND due_date > p_received_at::date
        AND interest_paid < interest_due
      ORDER BY due_date, installment_no
      LIMIT 1 FOR UPDATE;
      IF FOUND THEN
        v_take := LEAST(v_remaining, GREATEST(v_item.interest_due - v_item.interest_paid, 0));
        UPDATE public.schedule_items SET interest_paid = interest_paid + v_take,
          status = CASE WHEN principal_paid >= principal_due AND interest_paid + v_take >= interest_due
            THEN 'paid' ELSE 'partial' END WHERE id = v_item.id;
        v_interest_paid := v_interest_paid + v_take;
        v_remaining := v_remaining - v_take;
        INSERT INTO public.payment_schedule_allocations(payment_id, schedule_item_id, interest_amount)
        VALUES(p_payment_id, v_item.id, v_take);
      END IF;
    END IF;

    SELECT COALESCE(SUM(lpc.amount), 0) - COALESCE((
      SELECT SUM(a.interest_amount) FROM public.payment_schedule_allocations a
      JOIN public.payments p ON p.id = a.payment_id
      WHERE p.loan_id = p_loan_id AND p.status = 'confirmed' AND a.schedule_item_id IS NULL
    ), 0) INTO v_post_maturity_interest
    FROM public.loan_period_charges lpc
    WHERE lpc.loan_id = p_loan_id AND lpc.charge_type = 'interest_charge'
      AND lpc.period_date > COALESCE((SELECT MAX(due_date) FROM public.schedule_items WHERE version_id = v_current), '0001-01-01'::date);
    v_post_maturity_interest := GREATEST(v_post_maturity_interest, 0);
    v_take := LEAST(v_remaining, v_post_maturity_interest);
    IF v_take > 0 THEN
      v_interest_paid := v_interest_paid + v_take;
      v_remaining := v_remaining - v_take;
      INSERT INTO public.payment_schedule_allocations(payment_id, interest_amount)
      VALUES(p_payment_id, v_take);
    END IF;

    IF v_remaining > 0 AND v_balance > 0 THEN
      v_principal_paid := LEAST(v_remaining, v_balance);
      v_principal_to_allocate := v_principal_paid;
      FOR v_item IN
        SELECT id, principal_due, principal_paid, interest_due, interest_paid
        FROM public.schedule_items WHERE version_id = v_current
          AND due_date <= p_received_at::date AND principal_paid < principal_due
        ORDER BY due_date, installment_no FOR UPDATE
      LOOP
        EXIT WHEN v_principal_to_allocate <= 0;
        v_take := LEAST(v_principal_to_allocate, GREATEST(v_item.principal_due - v_item.principal_paid, 0));
        UPDATE public.schedule_items SET principal_paid = principal_paid + v_take,
          status = CASE WHEN principal_paid + v_take >= principal_due AND interest_paid >= interest_due
            THEN 'paid' ELSE 'partial' END WHERE id = v_item.id;
        v_principal_to_allocate := v_principal_to_allocate - v_take;
        INSERT INTO public.payment_schedule_allocations(payment_id, schedule_item_id, principal_amount)
        VALUES(p_payment_id, v_item.id, v_take);
      END LOOP;
      -- Keep only the unmatched principal remainder in the unscheduled row;
      -- the scheduled portion was already recorded inside the loop.
      IF v_principal_to_allocate > 0 THEN
        INSERT INTO public.payment_schedule_allocations(payment_id, principal_amount)
        VALUES(p_payment_id, v_principal_to_allocate);
      END IF;
      v_remaining := v_remaining - v_principal_paid;
    END IF;
  ELSE
    -- Explicit legacy payment types are treated as overrides, with an audit
    -- reason. They cannot exceed the applicable outstanding balance.
    IF v_payment.payment_type = 'penalty' THEN
      SELECT GREATEST(COALESCE(SUM(amount), 0) - COALESCE((SELECT SUM(amount)
        FROM public.ledger_entries WHERE loan_id = p_loan_id AND type = 'penalty'), 0), 0)
      INTO v_penalty FROM public.penalties_fees WHERE loan_id = p_loan_id AND waived_at IS NULL;
      IF p_amount > v_penalty THEN RAISE EXCEPTION 'Payment exceeds outstanding penalties'; END IF;
      v_penalty_paid := p_amount;
      INSERT INTO public.payment_schedule_allocations(payment_id, penalty_amount)
      VALUES(p_payment_id, p_amount);
    ELSIF v_payment.payment_type = 'interest' THEN
      v_interest_paid := p_amount;
      INSERT INTO public.payment_schedule_allocations(payment_id, interest_amount)
      VALUES(p_payment_id, p_amount);
    ELSE
      IF p_amount > v_balance THEN RAISE EXCEPTION 'Principal payment exceeds the remaining principal balance'; END IF;
      v_principal_paid := p_amount;
      INSERT INTO public.payment_schedule_allocations(payment_id, principal_amount)
      VALUES(p_payment_id, p_amount);
    END IF;
    v_remaining := 0;
  END IF;

  IF v_remaining > 0 THEN
    RAISE EXCEPTION 'Payment exceeds the total amount owed; unallocated amount: %', v_remaining;
  END IF;
  IF ROUND(v_penalty_paid + v_interest_paid + v_principal_paid, 2) <> ROUND(p_amount, 2) THEN
    RAISE EXCEPTION 'Payment allocation does not equal the payment amount';
  END IF;

  -- Enforce the configurable current-interest minimum for ordinary receipts.
  IF v_payment.payment_type = 'installment'
     AND COALESCE((SELECT value FROM public.settings WHERE key = 'min_payment_rule'), 'current_interest') = 'current_interest' THEN
    IF p_amount - v_penalty_paid < v_interest_due_before AND
       (v_payment.minimum_approved_by IS NULL OR v_payment.minimum_approved_by = v_payment.recorded_by
        OR NULLIF(trim(v_payment.minimum_approval_reason), '') IS NULL) THEN
      RAISE EXCEPTION 'Payment must cover the current interest due';
    END IF;
  END IF;

  IF v_interest_paid > 0 THEN
    INSERT INTO public.ledger_entries(loan_id, type, amount, balance_after, payment_id, created_at)
    VALUES(p_loan_id, 'interest', v_interest_paid, v_balance, p_payment_id, p_received_at);
  END IF;
  IF v_principal_paid > 0 THEN
    v_balance := GREATEST(v_balance - v_principal_paid, 0);
    INSERT INTO public.ledger_entries(loan_id, type, amount, balance_after, payment_id, created_at)
    VALUES(p_loan_id, 'principal', v_principal_paid, v_balance, p_payment_id, p_received_at);
  END IF;
  IF v_penalty_paid > 0 THEN
    INSERT INTO public.ledger_entries(loan_id, type, amount, balance_after, payment_id, created_at)
    VALUES(p_loan_id, 'penalty', v_penalty_paid, v_balance, p_payment_id, p_received_at);
  END IF;

  UPDATE public.payments SET status = 'confirmed',
    principal_allocated = v_principal_paid, interest_allocated = v_interest_paid
  WHERE id = p_payment_id;

  v_schedule_changed := v_principal_paid <> v_planned_due_before
    OR v_penalty_paid > 0 OR v_interest_paid <> v_interest_due_before;

  IF v_schedule_changed THEN
    v_mode := COALESCE((SELECT value FROM public.settings WHERE key = 'recalc_mode_default'), 'A_keep_term');
    PERFORM public.regenerate_schedule(p_loan_id, p_received_at::date, v_mode,
      CASE WHEN p_received_at::date < CURRENT_DATE THEN 'Backdated payment' ELSE 'Payment allocation changed the projected schedule' END,
      v_actor, p_payment_id,
      CASE WHEN p_received_at::date < CURRENT_DATE THEN 'backdated_payment' ELSE 'payment' END);
  END IF;

  IF v_balance = 0 THEN
    UPDATE public.loans SET status = 'paid', updated_at = NOW() WHERE id = p_loan_id;
  END IF;
  INSERT INTO public.audit_logs(actor_id, action, entity, entity_id, after_data)
  VALUES(v_actor, 'payment_posted', 'payment', p_payment_id,
    jsonb_build_object('amount', p_amount, 'penalty_allocated', v_penalty_paid,
      'interest_allocated', v_interest_paid, 'principal_allocated',
      (SELECT principal_allocated FROM public.payments WHERE id = p_payment_id),
      'principal_outstanding', v_balance, 'override_reason', v_payment.allocation_override_reason));
  IF v_schedule_changed THEN
    INSERT INTO public.loan_events(loan_id, event_type, reason, details, requested_by)
    VALUES(p_loan_id, 'partial_payment', 'Payment differed from the scheduled amount',
      jsonb_build_object('payment_id', p_payment_id, 'amount', p_amount,
        'principal_allocated', (SELECT principal_allocated FROM public.payments WHERE id = p_payment_id),
        'interest_allocated', v_interest_paid), v_actor);
  END IF;
END;
$$;

