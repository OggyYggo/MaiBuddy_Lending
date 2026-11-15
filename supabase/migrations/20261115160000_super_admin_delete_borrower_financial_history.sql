-- Let an active super admin permanently delete an archived borrower and the
-- associated loan/payment data. This is an explicit destructive purge; regular
-- admins and loan officers remain unable to call it.

CREATE OR REPLACE FUNCTION public.protect_schedule_history()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_current BOOLEAN;
  v_pending_unfunded BOOLEAN;
BEGIN
  -- The borrower purge is a single, super-admin-only transaction. Permit its
  -- cascading deletes through schedule immutability guards after the function
  -- has set the transaction-local purge flag.
  IF current_setting('app.archive_permanent_delete', true) = 'on'
     AND public.is_super_admin() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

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

CREATE OR REPLACE FUNCTION public.permanently_delete_archived_borrower(p_borrower_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_borrower public.borrowers%ROWTYPE;
  v_application_ids UUID[];
  v_loan_ids UUID[];
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Only an active super admin can permanently delete archived records';
  END IF;

  SELECT * INTO v_borrower
  FROM public.borrowers
  WHERE id = p_borrower_id AND archived_at IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Archived borrower not found'; END IF;

  SELECT COALESCE(array_agg(a.id), ARRAY[]::UUID[]) INTO v_application_ids
  FROM public.applications a WHERE a.borrower_id = p_borrower_id;
  IF EXISTS (
    SELECT 1 FROM public.applications
    WHERE borrower_id = p_borrower_id AND archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'All applications must be archived before permanently deleting this borrower';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.borrower_id = p_borrower_id OR d.application_id = ANY(v_application_ids)
  ) THEN
    RAISE EXCEPTION 'This borrower has uploaded document records; remove those documents before permanently deleting the borrower';
  END IF;

  SELECT COALESCE(array_agg(l.id), ARRAY[]::UUID[]) INTO v_loan_ids
  FROM public.loans l
  WHERE l.borrower_id = p_borrower_id OR l.application_id = ANY(v_application_ids);

  -- Lock linked records before redaction and removal to avoid concurrent
  -- changes leaving orphaned records or audit snapshots containing PII.
  PERFORM 1 FROM public.applications WHERE id = ANY(v_application_ids) FOR UPDATE;
  PERFORM 1 FROM public.loans WHERE id = ANY(v_loan_ids) FOR UPDATE;

  UPDATE public.audit_logs
  SET before_data = jsonb_build_object('personal_data_redacted', true),
      after_data = CASE WHEN after_data IS NULL THEN NULL
        ELSE jsonb_build_object('personal_data_redacted', true) END
  WHERE (entity IN ('borrowers', 'borrower') AND entity_id = p_borrower_id)
     OR (entity IN ('applications', 'application') AND entity_id = ANY(v_application_ids))
     OR (entity IN ('loans', 'loan') AND entity_id = ANY(v_loan_ids))
     OR entity_id IN (
       SELECT p.id FROM public.payments p
       WHERE p.loan_id = ANY(v_loan_ids)
     );

  -- Allocations and period charges have schedule/payment references without
  -- cascading foreign keys, so remove them before deleting the loan tree.
  PERFORM set_config('app.archive_permanent_delete', 'on', true);
  DELETE FROM public.payment_schedule_allocations a
  WHERE a.payment_id IN (SELECT p.id FROM public.payments p WHERE p.loan_id = ANY(v_loan_ids));
  DELETE FROM public.loan_period_charges WHERE loan_id = ANY(v_loan_ids);
  -- Break the self-reference first so reversal entries cannot block the purge.
  UPDATE public.ledger_entries SET reversal_of = NULL WHERE loan_id = ANY(v_loan_ids);
  DELETE FROM public.ledger_entries WHERE loan_id = ANY(v_loan_ids);
  DELETE FROM public.loans WHERE id = ANY(v_loan_ids);
  DELETE FROM public.documents
  WHERE borrower_id = p_borrower_id OR application_id = ANY(v_application_ids);
  DELETE FROM public.applications WHERE id = ANY(v_application_ids);
  DELETE FROM public.borrowers WHERE id = p_borrower_id;
END;
$$;

REVOKE ALL ON FUNCTION public.permanently_delete_archived_borrower(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.permanently_delete_archived_borrower(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
