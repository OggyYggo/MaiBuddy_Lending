-- Version repayment plans and allocate a posted receipt against the oldest
-- outstanding charges before reducing principal.

CREATE TABLE IF NOT EXISTS public.schedule_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id UUID NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  version_no INTEGER NOT NULL CHECK (version_no > 0),
  trigger_type TEXT NOT NULL CHECK (trigger_type IN (
    'original', 'payment', 'reversal', 'backdated_payment',
    'extension', 'restructure', 'settings_change'
  )),
  trigger_ref UUID,
  mode TEXT CHECK (mode IN ('A_keep_term', 'B_extend')),
  reason TEXT,
  principal_outstanding NUMERIC(14,2) NOT NULL DEFAULT 0,
  interest_outstanding NUMERIC(14,2) NOT NULL DEFAULT 0,
  penalty_outstanding NUMERIC(14,2) NOT NULL DEFAULT 0,
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (loan_id, version_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS schedule_versions_one_current
  ON public.schedule_versions(loan_id) WHERE is_current;
CREATE INDEX IF NOT EXISTS schedule_versions_loan_created
  ON public.schedule_versions(loan_id, created_at DESC);
ALTER TABLE public.schedule_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Schedule versions viewable by authenticated users" ON public.schedule_versions;
CREATE POLICY "Schedule versions viewable by authenticated users"
  ON public.schedule_versions FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'active'));

ALTER TABLE public.schedule_items
  ADD COLUMN IF NOT EXISTS version_id UUID REFERENCES public.schedule_versions(id),
  ADD COLUMN IF NOT EXISTS planned_principal NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS planned_interest NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS planned_total NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS planned_due_date DATE;

ALTER TABLE public.schedule_items
  DROP CONSTRAINT IF EXISTS schedule_items_loan_id_installment_no_key;
CREATE UNIQUE INDEX IF NOT EXISTS schedule_items_version_installment_unique
  ON public.schedule_items(version_id, installment_no) WHERE version_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS schedule_items_version_due
  ON public.schedule_items(version_id, due_date, installment_no);

-- Existing schedules become their loan's original version. The migration
-- snapshots the schedule as it exists at migration time; older edits cannot
-- be reconstructed from the current schema.
INSERT INTO public.schedule_versions (
  loan_id, version_no, trigger_type, principal_outstanding,
  interest_outstanding, penalty_outstanding, is_current
)
SELECT l.id, 1, 'original', l.principal,
  COALESCE((SELECT SUM(GREATEST(si.interest_due - si.interest_paid, 0))
    FROM public.schedule_items si WHERE si.loan_id = l.id), 0),
  COALESCE((SELECT SUM(pf.amount) FROM public.penalties_fees pf
    WHERE pf.loan_id = l.id AND pf.waived_at IS NULL), 0), TRUE
FROM public.loans l
WHERE EXISTS (SELECT 1 FROM public.schedule_items si WHERE si.loan_id = l.id)
ON CONFLICT (loan_id, version_no) DO NOTHING;

UPDATE public.schedule_items si
SET version_id = sv.id,
    planned_principal = COALESCE(si.planned_principal, si.principal_due),
    planned_interest = COALESCE(si.planned_interest, si.interest_due),
    planned_total = COALESCE(si.planned_total, si.principal_due + si.interest_due),
    planned_due_date = COALESCE(si.planned_due_date, si.due_date)
FROM public.schedule_versions sv
WHERE sv.loan_id = si.loan_id AND sv.version_no = 1 AND si.version_id IS NULL;

CREATE TABLE IF NOT EXISTS public.loan_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id UUID NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'partial_payment', 'missed_payment', 'extension', 'restructure',
    'penalty_waiver', 'write_off'
  )),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  details JSONB,
  requested_by UUID NOT NULL REFERENCES public.profiles(id),
  approved_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS loan_events_loan_created ON public.loan_events(loan_id, created_at DESC);
ALTER TABLE public.loan_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Loan events viewable by active staff" ON public.loan_events;
CREATE POLICY "Loan events viewable by active staff" ON public.loan_events
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'active'));

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS allocation_override_reason TEXT,
  ADD COLUMN IF NOT EXISTS minimum_approved_by UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS minimum_approval_reason TEXT;
ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE public.payments ADD CONSTRAINT payments_status_check
  CHECK (status IN ('pending', 'confirmed', 'rejected', 'reversed'));
ALTER TABLE public.ledger_entries
  ADD COLUMN IF NOT EXISTS reversal_of UUID REFERENCES public.ledger_entries(id);

CREATE TABLE IF NOT EXISTS public.payment_schedule_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES public.payments(id),
  schedule_item_id UUID REFERENCES public.schedule_items(id),
  penalty_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  interest_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  principal_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payment_allocations_payment ON public.payment_schedule_allocations(payment_id);
ALTER TABLE public.payment_schedule_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Payment allocations viewable by active staff" ON public.payment_schedule_allocations;
CREATE POLICY "Payment allocations viewable by active staff" ON public.payment_schedule_allocations
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'active'));

INSERT INTO public.settings(key, value, description)
SELECT setting.key, setting.value, setting.description
FROM (VALUES
  ('recalc_mode_default', 'A_keep_term', 'Default schedule recalculation mode after a payment changes the projection.'),
  ('interest_accrual', 'monthly', 'Interest accrual method: monthly or daily.'),
  ('penalty_type', 'percent', 'Late penalty setting type: fixed or percent.'),
  ('min_payment_rule', 'current_interest', 'Minimum payment rule: current_interest or none.'),
  ('overpayment_rule', 'reduce_principal', 'Overpayments are applied to principal and remaining installments are recalculated.'),
  ('post_maturity_interest', 'true', 'Continue monthly interest when principal remains after maturity.')
) AS setting(key, value, description)
ON CONFLICT (key) DO NOTHING;
INSERT INTO public.settings(key, value, description)
SELECT 'penalty_value', COALESCE((SELECT value FROM public.settings WHERE key = 'late_payment_penalty_rate'), '0'),
  'Late penalty value; percent uses a decimal fraction.'
ON CONFLICT (key) DO NOTHING;

-- Charges are keyed by loan, period, and type so repeated nightly runs do not
-- post duplicate interest or late penalties.
CREATE TABLE IF NOT EXISTS public.loan_period_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  loan_id UUID NOT NULL REFERENCES public.loans(id) ON DELETE CASCADE,
  period_date DATE NOT NULL,
  charge_type TEXT NOT NULL CHECK (charge_type IN ('interest_charge', 'penalty_charge')),
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  schedule_item_id UUID REFERENCES public.schedule_items(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (loan_id, period_date, charge_type)
);
ALTER TABLE public.loan_period_charges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Period charges viewable by active staff" ON public.loan_period_charges;
CREATE POLICY "Period charges viewable by active staff" ON public.loan_period_charges
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'active'));

DO $$
DECLARE constraint_row RECORD;
BEGIN
  FOR constraint_row IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.ledger_entries'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%type%'
  LOOP
    EXECUTE format('ALTER TABLE public.ledger_entries DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END;
$$;
ALTER TABLE public.ledger_entries ADD CONSTRAINT ledger_entries_type_check
  CHECK (type IN ('disbursement', 'interest', 'principal', 'penalty', 'fee', 'adjustment',
    'interest_charge', 'penalty_charge', 'penalty_waiver', 'payment_penalty',
    'payment_interest', 'payment_principal', 'reversal'));

CREATE OR REPLACE FUNCTION public.post_due_loan_charges(p_as_of DATE DEFAULT CURRENT_DATE)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_loan RECORD;
  v_item RECORD;
  v_opening NUMERIC(14,2);
  v_interest NUMERIC(14,2);
  v_penalty NUMERIC(14,2);
  v_grace_days INTEGER;
  v_penalty_type TEXT;
  v_penalty_value NUMERIC;
  v_charge_id UUID;
  v_inserted INTEGER := 0;
  v_period DATE;
  v_last_due DATE;
BEGIN
  FOR v_loan IN
    SELECT l.id, l.principal, l.monthly_rate, l.status, sv.id AS version_id
    FROM public.loans l JOIN public.schedule_versions sv ON sv.loan_id = l.id AND sv.is_current
    WHERE l.status IN ('active', 'overdue')
    FOR UPDATE OF l
  LOOP
    FOR v_item IN
      SELECT * FROM public.schedule_items
      WHERE version_id = v_loan.version_id AND due_date <= p_as_of
      ORDER BY due_date, installment_no
    LOOP
      v_period := v_item.due_date;
      SELECT GREATEST(v_loan.principal - COALESCE(SUM(amount), 0), 0)
      INTO v_opening FROM public.ledger_entries
      WHERE loan_id = v_loan.id AND type = 'principal'
        AND created_at::date < v_period;
      v_opening := COALESCE(v_opening, v_loan.principal);
      v_interest := ROUND(v_opening * v_loan.monthly_rate, 2);

      INSERT INTO public.loan_period_charges(loan_id, period_date, charge_type, amount, schedule_item_id)
      VALUES(v_loan.id, v_period, 'interest_charge', v_interest, v_item.id)
      ON CONFLICT (loan_id, period_date, charge_type) DO NOTHING
      RETURNING id INTO v_charge_id;
      IF v_charge_id IS NOT NULL THEN
        INSERT INTO public.ledger_entries(loan_id, type, amount, balance_after, created_at)
        VALUES(v_loan.id, 'interest_charge', v_interest, v_opening, v_period::timestamptz);
        UPDATE public.schedule_items SET interest_due = interest_paid + v_interest
        WHERE id = v_item.id;
        v_inserted := v_inserted + 1;
      END IF;
      v_charge_id := NULL;

      v_grace_days := COALESCE((SELECT value::integer FROM public.settings WHERE key = 'grace_days'), 0);
      v_penalty_type := COALESCE((SELECT value FROM public.settings WHERE key = 'penalty_type'), 'percent');
      v_penalty_value := COALESCE((SELECT value::numeric FROM public.settings WHERE key = 'penalty_value'), 0);
      IF p_as_of > v_period + v_grace_days
         AND (v_item.principal_paid < v_item.principal_due OR v_item.interest_paid < v_item.interest_due) THEN
        IF v_penalty_type = 'fixed' THEN
          v_penalty := ROUND(v_penalty_value, 2);
        ELSE
          v_penalty := ROUND(GREATEST(v_item.principal_due - v_item.principal_paid, 0)
            + GREATEST(v_item.interest_due - v_item.interest_paid, 0), 2) * v_penalty_value;
          v_penalty := ROUND(v_penalty, 2);
        END IF;
        INSERT INTO public.loan_period_charges(loan_id, period_date, charge_type, amount, schedule_item_id)
        VALUES(v_loan.id, v_period, 'penalty_charge', v_penalty, v_item.id)
        ON CONFLICT (loan_id, period_date, charge_type) DO NOTHING
        RETURNING id INTO v_charge_id;
        IF v_charge_id IS NOT NULL THEN
          INSERT INTO public.penalties_fees(loan_id, kind, amount, reason, created_at)
          VALUES(v_loan.id, 'late_payment', v_penalty, 'Late installment penalty', NOW());
          INSERT INTO public.ledger_entries(loan_id, type, amount, balance_after, created_at)
          VALUES(v_loan.id, 'penalty_charge', v_penalty, v_opening, NOW());
          v_inserted := v_inserted + 1;
        END IF;
      END IF;
    END LOOP;

    IF COALESCE((SELECT value::boolean FROM public.settings WHERE key = 'post_maturity_interest'), TRUE) THEN
      SELECT MAX(due_date) INTO v_last_due FROM public.schedule_items WHERE version_id = v_loan.version_id;
      v_period := (v_last_due + INTERVAL '1 month')::date;
      WHILE v_last_due IS NOT NULL AND v_period <= p_as_of LOOP
        SELECT GREATEST(v_loan.principal - COALESCE(SUM(amount), 0), 0)
        INTO v_opening FROM public.ledger_entries
        WHERE loan_id = v_loan.id AND type = 'principal'
          AND created_at::date < v_period;
        v_opening := COALESCE(v_opening, v_loan.principal);
        v_interest := ROUND(v_opening * v_loan.monthly_rate, 2);
        INSERT INTO public.loan_period_charges(loan_id, period_date, charge_type, amount)
        VALUES(v_loan.id, v_period, 'interest_charge', v_interest)
        ON CONFLICT (loan_id, period_date, charge_type) DO NOTHING
        RETURNING id INTO v_charge_id;
        IF v_charge_id IS NOT NULL THEN
          INSERT INTO public.ledger_entries(loan_id, type, amount, balance_after, created_at)
          VALUES(v_loan.id, 'interest_charge', v_interest, v_opening, v_period::timestamptz);
          v_inserted := v_inserted + 1;
        END IF;
        v_charge_id := NULL;
        v_period := (v_period + INTERVAL '1 month')::date;
      END LOOP;
    END IF;

    IF EXISTS (SELECT 1 FROM public.schedule_items
      WHERE version_id = v_loan.version_id AND due_date < p_as_of
        AND status <> 'paid') THEN
      UPDATE public.loans SET status = 'overdue', updated_at = NOW() WHERE id = v_loan.id;
    END IF;
  END LOOP;
  RETURN v_inserted;
END;
$$;
REVOKE ALL ON FUNCTION public.post_due_loan_charges(DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.post_due_loan_charges(DATE) TO service_role;

-- Schedule the idempotent charge function when the Supabase project has pg_cron.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('maibuddy-due-loan-charges', '5 0 * * *',
      'SELECT public.post_due_loan_charges(CURRENT_DATE)');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped: %', SQLERRM;
END;
$$;

-- Every schedule inserted by existing loan-creation functions is attached to
-- an original version and receives a frozen copy of its planned amounts.
CREATE OR REPLACE FUNCTION public.attach_schedule_version()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_version_id UUID;
BEGIN
  IF NEW.version_id IS NULL THEN
    SELECT id INTO v_version_id FROM public.schedule_versions
    WHERE loan_id = NEW.loan_id AND is_current FOR UPDATE;
    IF v_version_id IS NULL THEN
      INSERT INTO public.schedule_versions(loan_id, version_no, trigger_type, principal_outstanding, created_by, is_current)
      SELECT l.id, 1, 'original', l.principal, auth.uid(), TRUE
      FROM public.loans l WHERE l.id = NEW.loan_id
      ON CONFLICT (loan_id, version_no) DO UPDATE SET is_current = TRUE
      RETURNING id INTO v_version_id;
    END IF;
    NEW.version_id := v_version_id;
  END IF;
  UPDATE public.schedule_versions sv SET principal_outstanding = l.principal
  FROM public.loans l
  WHERE sv.id = NEW.version_id AND sv.version_no = 1 AND l.id = NEW.loan_id
    AND l.status = 'pending_disbursement' AND l.disbursed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.ledger_entries le WHERE le.loan_id = l.id)
    AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.loan_id = l.id);
  NEW.planned_principal := COALESCE(NEW.planned_principal, NEW.principal_due);
  NEW.planned_interest := COALESCE(NEW.planned_interest, NEW.interest_due);
  NEW.planned_total := COALESCE(NEW.planned_total, NEW.principal_due + NEW.interest_due);
  NEW.planned_due_date := COALESCE(NEW.planned_due_date, NEW.due_date);
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS attach_schedule_version_before_insert ON public.schedule_items;
CREATE TRIGGER attach_schedule_version_before_insert
  BEFORE INSERT ON public.schedule_items
  FOR EACH ROW EXECUTE FUNCTION public.attach_schedule_version();

-- Superseded schedules and the original planned figures are append-only.
CREATE OR REPLACE FUNCTION public.protect_schedule_history()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_is_current BOOLEAN;
  v_pending_unfunded BOOLEAN;
BEGIN
  IF TG_TABLE_NAME = 'schedule_versions' THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Schedule versions cannot be deleted'; END IF;
    SELECT l.status = 'pending_disbursement' AND l.disbursed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.ledger_entries le WHERE le.loan_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.loan_id = l.id)
    INTO v_pending_unfunded FROM public.loans l WHERE l.id = OLD.loan_id;
    IF OLD.version_no = 1 AND (
      NEW.loan_id IS DISTINCT FROM OLD.loan_id OR NEW.version_no IS DISTINCT FROM OLD.version_no OR
      NEW.trigger_type IS DISTINCT FROM OLD.trigger_type OR NEW.trigger_ref IS DISTINCT FROM OLD.trigger_ref OR
      NEW.principal_outstanding IS DISTINCT FROM OLD.principal_outstanding OR
      NEW.interest_outstanding IS DISTINCT FROM OLD.interest_outstanding OR
      NEW.penalty_outstanding IS DISTINCT FROM OLD.penalty_outstanding OR
      NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.created_at IS DISTINCT FROM OLD.created_at
    ) AND NOT COALESCE(v_pending_unfunded, FALSE) THEN
      RAISE EXCEPTION 'Original schedule version is immutable';
    END IF;
    IF OLD.is_current = FALSE AND NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'Superseded schedule versions are immutable';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN RETURN NEW; END IF;
  IF TG_OP = 'DELETE' THEN
    SELECT is_current INTO v_is_current FROM public.schedule_versions WHERE id = OLD.version_id;
    SELECT l.status = 'pending_disbursement' AND l.disbursed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.ledger_entries le WHERE le.loan_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.loan_id = l.id)
    INTO v_pending_unfunded FROM public.loans l WHERE l.id = OLD.loan_id;
    IF EXISTS (SELECT 1 FROM public.schedule_versions WHERE id = OLD.version_id AND version_no = 1)
       AND NOT COALESCE(v_pending_unfunded, FALSE) THEN
      RAISE EXCEPTION 'Original schedule rows cannot be deleted';
    END IF;
    IF NOT COALESCE(v_is_current, FALSE) THEN RAISE EXCEPTION 'Superseded schedule rows cannot be deleted'; END IF;
    RETURN OLD;
  END IF;

  SELECT is_current INTO v_is_current FROM public.schedule_versions WHERE id = OLD.version_id;
  IF NOT COALESCE(v_is_current, FALSE) THEN RAISE EXCEPTION 'Superseded schedule rows are immutable'; END IF;
  SELECT l.status = 'pending_disbursement' AND l.disbursed_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.ledger_entries le WHERE le.loan_id = l.id)
    AND NOT EXISTS (SELECT 1 FROM public.payments p WHERE p.loan_id = l.id)
  INTO v_pending_unfunded FROM public.loans l WHERE l.id = OLD.loan_id;
  IF NOT COALESCE(v_pending_unfunded, FALSE) AND (
     NEW.version_id IS DISTINCT FROM OLD.version_id OR
     NEW.planned_principal IS DISTINCT FROM OLD.planned_principal OR
     NEW.planned_interest IS DISTINCT FROM OLD.planned_interest OR
     NEW.planned_total IS DISTINCT FROM OLD.planned_total OR
     NEW.planned_due_date IS DISTINCT FROM OLD.planned_due_date OR
     (EXISTS (SELECT 1 FROM public.schedule_versions WHERE id = OLD.version_id AND version_no = 1)
       AND (NEW.installment_no IS DISTINCT FROM OLD.installment_no OR NEW.due_date IS DISTINCT FROM OLD.due_date))) THEN
    RAISE EXCEPTION 'Planned schedule figures are immutable';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_schedule_versions ON public.schedule_versions;
CREATE TRIGGER protect_schedule_versions BEFORE UPDATE OR DELETE ON public.schedule_versions
  FOR EACH ROW EXECUTE FUNCTION public.protect_schedule_history();
DROP TRIGGER IF EXISTS protect_schedule_items ON public.schedule_items;
CREATE TRIGGER protect_schedule_items BEFORE UPDATE OR DELETE ON public.schedule_items
  FOR EACH ROW EXECUTE FUNCTION public.protect_schedule_history();

DROP FUNCTION IF EXISTS public.regenerate_schedule(UUID, DATE, TEXT, TEXT, UUID, UUID);
CREATE FUNCTION public.regenerate_schedule(
  p_loan_id UUID,
  p_as_of DATE,
  p_mode TEXT DEFAULT 'A_keep_term',
  p_reason TEXT DEFAULT 'Payment changed the projected repayment schedule',
  p_actor UUID DEFAULT auth.uid(),
  p_trigger_ref UUID DEFAULT NULL,
  p_trigger_type TEXT DEFAULT 'payment'
)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_loan public.loans%ROWTYPE;
  v_current UUID;
  v_version UUID;
  v_version_no INTEGER;
  v_balance NUMERIC(14,2);
  v_n INTEGER;
  v_rate NUMERIC;
  v_payment NUMERIC;
  v_interest NUMERIC;
  v_principal_due NUMERIC;
  v_due DATE;
  v_start_date DATE;
  v_next_installment INTEGER;
  v_principal_fixed NUMERIC(14,2);
  v_sim_balance NUMERIC(14,2);
  v_sim_interest NUMERIC(14,2);
  v_sim_principal NUMERIC(14,2);
  v_previous_due DATE;
  v_i INTEGER;
  v_penalty NUMERIC(14,2);
  v_arrears NUMERIC(14,2);
  v_event UUID;
BEGIN
  IF auth.uid() IS NULL OR p_actor IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Authenticated actor is required';
  END IF;
  IF p_mode NOT IN ('A_keep_term', 'B_extend') THEN RAISE EXCEPTION 'Invalid schedule mode'; END IF;
  IF p_trigger_type NOT IN ('payment', 'reversal', 'backdated_payment', 'extension', 'restructure', 'settings_change') THEN
    RAISE EXCEPTION 'Invalid schedule trigger type';
  END IF;
  IF p_mode = 'B_extend' AND NOT public.can_manage_staff() THEN
    RAISE EXCEPTION 'Only an admin can extend a loan term';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN RAISE EXCEPTION 'A reason is required'; END IF;

  SELECT * INTO v_loan FROM public.loans WHERE id = p_loan_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Loan not found'; END IF;
  SELECT borrowed_date INTO v_start_date FROM public.applications WHERE id = v_loan.application_id;
  v_start_date := COALESCE(v_start_date, v_loan.disbursed_at::date, v_loan.created_at::date, p_as_of);
  SELECT id INTO v_current FROM public.schedule_versions WHERE loan_id = p_loan_id AND is_current FOR UPDATE;
  IF v_current IS NULL THEN RAISE EXCEPTION 'Current schedule version not found'; END IF;

  v_balance := ROUND(GREATEST(v_loan.principal - COALESCE((
    SELECT SUM(amount) FROM public.ledger_entries
    WHERE loan_id = p_loan_id AND type = 'principal'
  ), 0), 0), 2);
  SELECT COALESCE(SUM(GREATEST(interest_due - interest_paid, 0)), 0) INTO v_arrears
  FROM public.schedule_items WHERE version_id = v_current AND due_date <= p_as_of;
  SELECT GREATEST(COALESCE(SUM(pf.amount), 0) - COALESCE((
    SELECT SUM(le.amount) FROM public.ledger_entries le
    JOIN public.payments p ON p.id = le.payment_id
    WHERE le.loan_id = p_loan_id AND le.type = 'penalty' AND p.status = 'confirmed'
  ), 0), 0) INTO v_penalty
  FROM public.penalties_fees pf WHERE pf.loan_id = p_loan_id AND pf.waived_at IS NULL;

  IF p_mode = 'B_extend' THEN
    INSERT INTO public.loan_events(loan_id, event_type, reason, details, requested_by, approved_by)
    VALUES (p_loan_id, 'extension', trim(p_reason), jsonb_build_object('mode', p_mode), p_actor, p_actor)
    RETURNING id INTO v_event;
    p_trigger_ref := COALESCE(p_trigger_ref, v_event);
  END IF;

  UPDATE public.schedule_versions SET is_current = FALSE WHERE id = v_current;
  SELECT COALESCE(MAX(version_no), 0) + 1 INTO v_version_no
  FROM public.schedule_versions WHERE loan_id = p_loan_id;
  INSERT INTO public.schedule_versions(
    loan_id, version_no, trigger_type, trigger_ref, mode, reason,
    principal_outstanding, interest_outstanding, penalty_outstanding, created_by
  ) VALUES (
    p_loan_id, v_version_no,
    p_trigger_type,
    p_trigger_ref, p_mode, trim(p_reason), v_balance, v_arrears, v_penalty, p_actor
  ) RETURNING id INTO v_version;

  -- Preserve elapsed rows for the historical view; only future installments
  -- are regenerated from live principal.
  INSERT INTO public.schedule_items(
    loan_id, installment_no, due_date, principal_due, interest_due,
    principal_paid, interest_paid, status, version_id,
    planned_principal, planned_interest, planned_total, planned_due_date
  )
  SELECT loan_id, installment_no, due_date, principal_due, interest_due,
    principal_paid, interest_paid, status, v_version,
    planned_principal, planned_interest, planned_total, planned_due_date
  FROM public.schedule_items
  WHERE version_id = v_current AND due_date <= p_as_of
  ORDER BY installment_no;

  SELECT COUNT(*) INTO v_n FROM public.schedule_items
  WHERE version_id = v_current AND due_date > p_as_of;
  IF v_n = 0 AND v_balance > 0 THEN v_n := 1; END IF;
  SELECT COALESCE(MAX(due_date), p_as_of) INTO v_previous_due
  FROM public.schedule_items WHERE version_id = v_current AND due_date <= p_as_of;
  SELECT COALESCE(MAX(installment_no), 0) + 1 INTO v_next_installment
  FROM public.schedule_items WHERE version_id = v_current AND due_date <= p_as_of;
  v_due := (v_start_date + make_interval(months => v_next_installment))::date;
  IF v_due <= p_as_of THEN
    v_next_installment := COALESCE((SELECT MAX(installment_no) FROM public.schedule_items WHERE version_id = v_current), 0) + 1;
    v_due := (p_as_of + INTERVAL '1 month')::date;
  END IF;

  v_rate := COALESCE(v_loan.monthly_rate, 0);
  IF p_mode = 'B_extend' THEN
    SELECT COALESCE((SELECT MAX(total_due) FROM public.schedule_items
      WHERE version_id = v_current AND due_date > p_as_of),
      (SELECT MAX(total_due) FROM public.schedule_items WHERE version_id = v_current), 0)
    INTO v_payment;
    IF v_loan.repayment_style = 'LUMP_SUM' THEN
      RAISE EXCEPTION 'Term extension is not supported for lump-sum loans';
    ELSIF v_loan.repayment_style = 'EQUAL_PRINCIPAL' THEN
      SELECT COALESCE((SELECT planned_principal FROM public.schedule_items
        WHERE version_id = v_current AND due_date > p_as_of ORDER BY due_date LIMIT 1),
        (SELECT planned_principal FROM public.schedule_items WHERE version_id = v_current
          ORDER BY due_date DESC LIMIT 1), 0)
      INTO v_principal_fixed;
      IF v_principal_fixed <= 0 THEN RAISE EXCEPTION 'Original principal installment is unavailable'; END IF;
      v_n := CEIL(v_balance / v_principal_fixed)::integer;
    ELSE
      IF v_payment <= 0 THEN RAISE EXCEPTION 'Original installment amount is unavailable'; END IF;
      v_n := 0;
      v_sim_balance := v_balance;
      WHILE v_sim_balance > 0 AND v_n < 1200 LOOP
        v_sim_interest := ROUND(v_sim_balance * v_rate, 2);
        v_sim_principal := LEAST(GREATEST(v_payment - v_sim_interest, 0), v_sim_balance);
        IF v_sim_principal <= 0 THEN RAISE EXCEPTION 'Installment does not reduce principal'; END IF;
        v_sim_balance := GREATEST(v_sim_balance - v_sim_principal, 0);
        v_n := v_n + 1;
      END LOOP;
      IF v_sim_balance > 0 THEN RAISE EXCEPTION 'Term extension exceeds supported duration'; END IF;
    END IF;
  ELSIF v_loan.repayment_style = 'EQUAL_PAYMENT' AND v_rate > 0 THEN
    v_payment := ROUND(v_balance * v_rate / (1 - POWER(1 + v_rate, -v_n)), 2);
  ELSIF v_loan.repayment_style = 'EQUAL_PAYMENT' THEN
    v_payment := ROUND(v_balance / v_n, 2);
  ELSE
    v_payment := 0;
  END IF;
  IF p_mode <> 'B_extend' OR v_loan.repayment_style <> 'EQUAL_PRINCIPAL' THEN
    v_principal_fixed := CASE WHEN v_n > 0 THEN ROUND(v_balance / v_n, 2) ELSE 0 END;
  END IF;

  FOR v_i IN 1..v_n LOOP
    v_interest := ROUND(v_balance * v_rate, 2);
    IF v_loan.repayment_style = 'LUMP_SUM' THEN
      v_principal_due := CASE WHEN v_i = v_n THEN v_balance ELSE 0 END;
    ELSIF v_loan.repayment_style = 'EQUAL_PRINCIPAL' THEN
      v_principal_due := CASE WHEN v_i = v_n THEN v_balance ELSE LEAST(v_principal_fixed, v_balance) END;
    ELSIF p_mode = 'B_extend' THEN
      v_principal_due := CASE WHEN v_i = v_n THEN v_balance ELSE LEAST(GREATEST(v_payment - v_interest, 0), v_balance) END;
    ELSE
      v_principal_due := CASE WHEN v_i = v_n THEN v_balance ELSE LEAST(GREATEST(v_payment - v_interest, 0), v_balance) END;
    END IF;

    INSERT INTO public.schedule_items(
      loan_id, installment_no, due_date, principal_due, interest_due,
      principal_paid, interest_paid, status, version_id,
    planned_principal, planned_interest, planned_total, planned_due_date
    ) VALUES (
      p_loan_id,
      v_next_installment + v_i - 1,
      v_due, v_principal_due, v_interest, 0, 0, 'pending', v_version,
      v_principal_due, v_interest, v_principal_due + v_interest, v_due
    );
    v_balance := ROUND(GREATEST(v_balance - v_principal_due, 0), 2);
    v_due := (v_start_date + make_interval(months => v_next_installment + v_i))::date;
  END LOOP;

  INSERT INTO public.audit_logs(actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (p_actor, 'schedule_recalculated', 'loan', p_loan_id,
    jsonb_build_object('version_id', v_current),
    jsonb_build_object('version_id', v_version, 'version_no', v_version_no,
      'mode', p_mode, 'reason', trim(p_reason), 'principal_outstanding',
      ROUND(GREATEST(v_loan.principal - COALESCE((SELECT SUM(amount) FROM public.ledger_entries
        WHERE loan_id = p_loan_id AND type = 'principal'), 0), 0), 2)));
  RETURN v_version;
END;
$$;
REVOKE ALL ON FUNCTION public.regenerate_schedule(UUID, DATE, TEXT, TEXT, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.regenerate_schedule(UUID, DATE, TEXT, TEXT, UUID, UUID, TEXT) TO authenticated;

-- Payment posting remains a single transaction. Receipts are allocated to
-- penalties, oldest due interest, then principal; principal excess is allowed.
CREATE OR REPLACE FUNCTION public.record_payment(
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
REVOKE ALL ON FUNCTION public.record_payment(UUID, UUID, NUMERIC, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_payment(UUID, UUID, NUMERIC, TIMESTAMPTZ) TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_payment_minimum_exception(p_payment_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_current UUID;
  v_interest NUMERIC(14,2);
  v_penalty NUMERIC(14,2);
  v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT public.can_manage_staff() THEN
    RAISE EXCEPTION 'Only an active admin can approve a below-interest payment';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN RAISE EXCEPTION 'Approval reason is required'; END IF;
  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND OR v_payment.payment_type <> 'installment' THEN
    RAISE EXCEPTION 'Only a pending automatic payment can receive a minimum exception';
  END IF;
  IF v_payment.recorded_by = v_actor THEN RAISE EXCEPTION 'The payment creator cannot approve their own exception'; END IF;
  SELECT id INTO v_current FROM public.schedule_versions WHERE loan_id = v_payment.loan_id AND is_current;
  SELECT COALESCE(SUM(GREATEST(interest_due - interest_paid, 0)), 0) INTO v_interest
  FROM public.schedule_items WHERE version_id = v_current AND due_date <= v_payment.received_at::date;
  SELECT v_interest + GREATEST(COALESCE((
    SELECT SUM(amount) FROM public.loan_period_charges
    WHERE loan_id = v_payment.loan_id AND charge_type = 'interest_charge'
      AND period_date > COALESCE((SELECT MAX(due_date) FROM public.schedule_items WHERE version_id = v_current), '0001-01-01'::date)
  ), 0) - COALESCE((
    SELECT SUM(a.interest_amount) FROM public.payment_schedule_allocations a
    JOIN public.payments p ON p.id = a.payment_id
    WHERE p.loan_id = v_payment.loan_id AND p.status = 'confirmed' AND a.schedule_item_id IS NULL
  ), 0), 0) INTO v_interest;
  SELECT GREATEST(COALESCE(SUM(pf.amount), 0) - COALESCE((
    SELECT SUM(le.amount) FROM public.ledger_entries le JOIN public.payments p ON p.id = le.payment_id
    WHERE le.loan_id = v_payment.loan_id AND le.type = 'penalty' AND p.status = 'confirmed'
  ), 0), 0) INTO v_penalty
  FROM public.penalties_fees pf WHERE pf.loan_id = v_payment.loan_id AND pf.waived_at IS NULL;
  IF v_payment.amount - v_penalty >= v_interest THEN RAISE EXCEPTION 'This payment meets the current interest minimum'; END IF;
  UPDATE public.payments SET minimum_approved_by = v_actor, minimum_approval_reason = trim(p_reason)
  WHERE id = p_payment_id;
  INSERT INTO public.audit_logs(actor_id, action, entity, entity_id, after_data)
  VALUES(v_actor, 'payment_minimum_exception_approved', 'payment', p_payment_id,
    jsonb_build_object('reason', trim(p_reason), 'amount', v_payment.amount, 'interest_due', v_interest));
END;
$$;
REVOKE ALL ON FUNCTION public.approve_payment_minimum_exception(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_payment_minimum_exception(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.reverse_payment(p_payment_id UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_loan public.loans%ROWTYPE;
  v_current UUID;
  v_actor UUID := auth.uid();
  v_balance NUMERIC(14,2);
  v_entry RECORD;
  v_allocation RECORD;
  v_old_item RECORD;
BEGIN
  IF v_actor IS NULL OR NOT public.can_manage_staff() THEN
    RAISE EXCEPTION 'Only an active admin can reverse a posted payment';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) = 0 THEN RAISE EXCEPTION 'A reversal reason is required'; END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_payment.status <> 'confirmed' THEN
    RAISE EXCEPTION 'Only a confirmed payment can be reversed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.payment_schedule_allocations WHERE payment_id = p_payment_id) THEN
    RAISE EXCEPTION 'This payment predates allocation history and cannot be reversed automatically';
  END IF;
  SELECT * INTO v_loan FROM public.loans WHERE id = v_payment.loan_id FOR UPDATE;
  SELECT id INTO v_current FROM public.schedule_versions WHERE loan_id = v_payment.loan_id AND is_current FOR UPDATE;
  v_balance := ROUND(GREATEST(v_loan.principal - COALESCE((SELECT SUM(amount)
    FROM public.ledger_entries WHERE loan_id = v_payment.loan_id AND type = 'principal'), 0), 0), 2);

  FOR v_entry IN
    SELECT le.* FROM public.ledger_entries le
    WHERE le.payment_id = p_payment_id
      AND NOT EXISTS (SELECT 1 FROM public.ledger_entries rev WHERE rev.reversal_of = le.id)
    ORDER BY le.created_at, le.id
  LOOP
    IF v_entry.type = 'principal' THEN v_balance := ROUND(v_balance + v_entry.amount, 2); END IF;
    INSERT INTO public.ledger_entries(loan_id, type, amount, balance_after, payment_id, reversal_of, created_at)
    VALUES(v_payment.loan_id, 'reversal', -v_entry.amount, v_balance, p_payment_id, v_entry.id, NOW());
  END LOOP;

  FOR v_allocation IN
    SELECT a.*, si.installment_no, si.due_date
    FROM public.payment_schedule_allocations a
    LEFT JOIN public.schedule_items si ON si.id = a.schedule_item_id
    WHERE a.payment_id = p_payment_id
  LOOP
    IF v_allocation.schedule_item_id IS NULL THEN CONTINUE; END IF;
    SELECT id INTO v_old_item FROM public.schedule_items
    WHERE version_id = v_current AND installment_no = v_allocation.installment_no
      AND due_date = v_allocation.due_date LIMIT 1 FOR UPDATE;
    IF v_old_item.id IS NOT NULL THEN
      UPDATE public.schedule_items
      SET principal_paid = GREATEST(principal_paid - v_allocation.principal_amount, 0),
          interest_paid = GREATEST(interest_paid - v_allocation.interest_amount, 0),
          status = CASE
            WHEN GREATEST(principal_paid - v_allocation.principal_amount, 0) >= principal_due
             AND GREATEST(interest_paid - v_allocation.interest_amount, 0) >= interest_due THEN 'paid'
            WHEN GREATEST(principal_paid - v_allocation.principal_amount, 0) > 0
              OR GREATEST(interest_paid - v_allocation.interest_amount, 0) > 0 THEN 'partial'
            ELSE 'pending' END
      WHERE id = v_old_item.id;
    END IF;
  END LOOP;

  UPDATE public.payments SET status = 'reversed' WHERE id = p_payment_id;
  UPDATE public.loans SET status = CASE
    WHEN v_balance <= 0 THEN 'paid'
    WHEN maturity_date IS NOT NULL AND maturity_date < CURRENT_DATE THEN 'overdue'
    ELSE 'active' END, updated_at = NOW()
  WHERE id = v_payment.loan_id;
  PERFORM public.regenerate_schedule(v_payment.loan_id, v_payment.received_at::date,
    COALESCE((SELECT value FROM public.settings WHERE key = 'recalc_mode_default'), 'A_keep_term'),
    'Payment reversed: ' || trim(p_reason), v_actor, p_payment_id, 'reversal');
  INSERT INTO public.audit_logs(actor_id, action, entity, entity_id, before_data, after_data)
  VALUES(v_actor, 'payment_reversed', 'payment', p_payment_id,
    jsonb_build_object('status', 'confirmed', 'amount', v_payment.amount),
    jsonb_build_object('status', 'reversed', 'reason', trim(p_reason), 'principal_outstanding', v_balance));
END;
$$;
REVOKE ALL ON FUNCTION public.reverse_payment(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_payment(UUID, TEXT) TO authenticated;

CREATE OR REPLACE VIEW public.loan_current_due AS
SELECT si.loan_id, si.version_id, si.id AS schedule_item_id, si.installment_no,
  si.due_date, si.planned_principal, si.planned_interest, si.planned_total,
  GREATEST(si.principal_due - si.principal_paid, 0) AS principal_outstanding,
  CASE WHEN si.due_date <= CURRENT_DATE THEN GREATEST(si.interest_due - si.interest_paid, 0) ELSE 0 END AS interest_arrears,
  CASE WHEN si.due_date > CURRENT_DATE THEN GREATEST(si.interest_due - si.interest_paid, 0) ELSE 0 END AS current_interest,
  GREATEST(COALESCE((SELECT SUM(pf.amount) FROM public.penalties_fees pf
    WHERE pf.loan_id = si.loan_id AND pf.waived_at IS NULL), 0) - COALESCE((
      SELECT SUM(le.amount) FROM public.ledger_entries le JOIN public.payments p ON p.id = le.payment_id
      WHERE le.loan_id = si.loan_id AND le.type = 'penalty' AND p.status = 'confirmed'
    ), 0), 0) AS penalty_outstanding,
  GREATEST(si.principal_due - si.principal_paid, 0) + GREATEST(si.interest_due - si.interest_paid, 0) AS total_due_now,
  si.principal_paid + si.interest_paid AS amount_paid,
  CASE WHEN si.status = 'paid' THEN 'paid'
       WHEN si.due_date < CURRENT_DATE THEN 'past_due'
       WHEN si.principal_paid > 0 OR si.interest_paid > 0 THEN 'partial'
       ELSE 'due' END AS status
FROM public.schedule_items si
JOIN public.schedule_versions sv ON sv.id = si.version_id AND sv.is_current;
REVOKE ALL ON public.loan_current_due FROM PUBLIC, anon;
GRANT SELECT ON public.loan_current_due TO authenticated;

NOTIFY pgrst, 'reload schema';
