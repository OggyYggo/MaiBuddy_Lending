ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS first_viewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_viewed_by UUID REFERENCES public.profiles(id);

-- Existing public applications are historical; do not make the migration
-- appear as a large wave of unread applicants.
UPDATE public.applications
SET first_viewed_at = COALESCE(created_at, NOW())
WHERE first_viewed_at IS NULL;

CREATE INDEX IF NOT EXISTS applications_new_online_idx
  ON public.applications(created_at DESC)
  WHERE submission_source = 'online' AND first_viewed_at IS NULL AND archived_at IS NULL;

CREATE OR REPLACE FUNCTION public.initialize_application_view_state()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.submission_source = 'online' THEN
    NEW.first_viewed_at := NULL;
    NEW.first_viewed_by := NULL;
  ELSE
    NEW.first_viewed_at := COALESCE(NEW.first_viewed_at, NOW());
    NEW.first_viewed_by := COALESCE(NEW.first_viewed_by, auth.uid());
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS initialize_application_view_state ON public.applications;
CREATE TRIGGER initialize_application_view_state
  BEFORE INSERT ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.initialize_application_view_state();

CREATE OR REPLACE FUNCTION public.protect_application_view_state()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.first_viewed_at IS DISTINCT FROM OLD.first_viewed_at
     OR NEW.first_viewed_by IS DISTINCT FROM OLD.first_viewed_by THEN
    IF current_setting('app.mark_application_viewed', true) IS DISTINCT FROM 'on'
       OR OLD.first_viewed_at IS NOT NULL
       OR NEW.first_viewed_at IS NULL
       OR NEW.first_viewed_by IS DISTINCT FROM auth.uid()
       OR NOT public.is_active_staff_session() THEN
      RAISE EXCEPTION 'Application view state can only be set once by active staff';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_application_view_state ON public.applications;
CREATE TRIGGER protect_application_view_state
  BEFORE UPDATE ON public.applications
  FOR EACH ROW EXECUTE FUNCTION public.protect_application_view_state();

INSERT INTO public.settings(key, value, description)
VALUES ('application_attention_limit_hours', '24', 'Hours before an online application in review is flagged as needing attention.')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.new_application_count()
RETURNS INTEGER LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT COUNT(*)::INTEGER
  FROM public.applications
  WHERE submission_source = 'online'
    AND first_viewed_at IS NULL
    AND archived_at IS NULL;
$$;
REVOKE ALL ON FUNCTION public.new_application_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.new_application_count() TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_application_viewed(p_application_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_application public.applications%ROWTYPE;
BEGIN
  IF NOT public.is_active_staff_session() THEN
    RAISE EXCEPTION 'Only active staff can mark an application as viewed';
  END IF;

  PERFORM set_config('app.mark_application_viewed', 'on', true);
  UPDATE public.applications
  SET first_viewed_at = NOW(), first_viewed_by = auth.uid()
  WHERE id = p_application_id
    AND submission_source = 'online'
    AND first_viewed_at IS NULL
    AND archived_at IS NULL
  RETURNING * INTO v_application;

  IF FOUND THEN
    INSERT INTO public.audit_logs(actor_id, action, entity, entity_id, after_data)
    VALUES(auth.uid(), 'application_first_viewed', 'application', p_application_id,
      jsonb_build_object('first_viewed_at', v_application.first_viewed_at,
        'first_viewed_by', v_application.first_viewed_by));
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_application_viewed(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_application_viewed(UUID) TO authenticated;

-- Realtime is optional at the database level; the admin UI also polls every
-- minute when replication is unavailable.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public' AND tablename = 'applications'
     ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.applications';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
