create table public.platform_owners (user_id uuid primary key references auth.users(id) on delete cascade);
create table public.lenders (
  id uuid primary key default gen_random_uuid(), name text not null, contact_email text, domain text,
  status text not null default 'active' check (status in ('active','suspended','ended')),
  fee_rate numeric(6,4) not null default 0.0050 check (fee_rate >= 0 and fee_rate <= 1),
  api_secret_encrypted text not null, latest_version_seen text, started_on date not null default current_date
);
create table public.lender_monthly_reports (
  id uuid primary key default gen_random_uuid(), lender_id uuid not null references public.lenders(id) on delete cascade,
  period_start date not null, collected numeric(14,2) not null check (collected >= 0),
  excluded numeric(14,2) not null default 0 check (excluded >= 0), active_loans int not null check (active_loans >= 0),
  active_borrowers int not null check (active_borrowers >= 0), overdue_amount numeric(14,2) not null default 0 check (overdue_amount >= 0),
  app_version text, received_at timestamptz not null default now(), unique (lender_id, period_start)
);
create table public.fee_invoices (
  id uuid primary key default gen_random_uuid(), lender_id uuid not null references public.lenders(id) on delete cascade,
  period_start date not null, basis_amount numeric(14,2) not null, fee_rate numeric(6,4) not null,
  fee_amount numeric(14,2) not null, status text not null default 'draft' check (status in ('draft','issued','paid','waived')),
  issued_at timestamptz, paid_at timestamptz, paid_reference text, note text, unique (lender_id, period_start)
);
create table public.platform_settings (id boolean primary key default true check (id), latest_app_version text not null default '1.0.0');
insert into public.platform_settings default values on conflict do nothing;
create table public.platform_audit_log (
  id bigint generated always as identity primary key, lender_id uuid references public.lenders(id) on delete set null,
  event_type text not null, period_start date, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index lender_monthly_reports_period_idx on public.lender_monthly_reports(period_start);
create index fee_invoices_lender_period_idx on public.fee_invoices(lender_id, period_start);
create index fee_invoices_status_idx on public.fee_invoices(status);
create index platform_audit_log_created_idx on public.platform_audit_log(created_at desc);

-- A non-recursive owner test avoids self-referencing RLS on platform_owners.
create or replace function public.is_platform_owner() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.platform_owners where user_id = (select auth.uid()))
$$;
revoke all on function public.is_platform_owner() from public, anon;
grant execute on function public.is_platform_owner() to authenticated, service_role;
alter table public.platform_owners enable row level security;
create policy owners_read_self on public.platform_owners for select to authenticated using (user_id = (select auth.uid()));
alter table public.lenders enable row level security;
alter table public.lender_monthly_reports enable row level security;
alter table public.fee_invoices enable row level security;
alter table public.platform_settings enable row level security;
alter table public.platform_audit_log enable row level security;
do $$
declare t text;
begin
  foreach t in array array['lenders','lender_monthly_reports','fee_invoices','platform_settings','platform_audit_log'] loop
    execute format('create policy platform_owner_all on public.%I for all to authenticated using ((select public.is_platform_owner())) with check ((select public.is_platform_owner()))', t);
  end loop;
end $$;

-- Transactional report/invoice/audit update. PostgreSQL round(numeric, 2) is half-up for nonnegative totals.
create or replace function public.ingest_lender_monthly_report(
  p_lender_id uuid, p_period_start date, p_collected numeric, p_excluded numeric,
  p_active_loans integer, p_active_borrowers integer, p_overdue_amount numeric, p_app_version text
) returns void language plpgsql security definer set search_path = '' as $$
declare old_collected numeric(14,2); invoice_status text; rate numeric(6,4); was_report boolean;
begin
  select collected into old_collected from public.lender_monthly_reports where lender_id=p_lender_id and period_start=p_period_start for update;
  was_report := found;
  select fee_rate into rate from public.lenders where id=p_lender_id and status <> 'ended' for update;
  if not found then raise exception 'unknown lender'; end if;
  insert into public.lender_monthly_reports(lender_id,period_start,collected,excluded,active_loans,active_borrowers,overdue_amount,app_version,received_at)
  values(p_lender_id,p_period_start,p_collected,p_excluded,p_active_loans,p_active_borrowers,p_overdue_amount,p_app_version,now())
  on conflict(lender_id,period_start) do update set collected=excluded.collected, excluded=excluded.excluded,
    active_loans=excluded.active_loans, active_borrowers=excluded.active_borrowers, overdue_amount=excluded.overdue_amount,
    app_version=excluded.app_version, received_at=now();
  select status into invoice_status from public.fee_invoices where lender_id=p_lender_id and period_start=p_period_start for update;
  if invoice_status is null then
    insert into public.fee_invoices(lender_id,period_start,basis_amount,fee_rate,fee_amount,status)
    values(p_lender_id,p_period_start,p_collected,rate,round(p_collected*rate,2),'draft');
  elsif invoice_status='draft' then
    update public.fee_invoices set basis_amount=p_collected,fee_rate=rate,fee_amount=round(p_collected*rate,2) where lender_id=p_lender_id and period_start=p_period_start;
  elsif invoice_status in ('issued','paid') and was_report and old_collected is distinct from p_collected then
    update public.fee_invoices set note='Report changed after invoice was issued; review correction.' where lender_id=p_lender_id and period_start=p_period_start;
  end if;
  insert into public.platform_audit_log(lender_id,event_type,period_start,details)
  values(p_lender_id,case when was_report then 'report.updated' else 'report.created' end,p_period_start,
    jsonb_build_object('collected',p_collected,'excluded',p_excluded,'app_version',p_app_version));
end $$;
revoke all on function public.ingest_lender_monthly_report(uuid,date,numeric,numeric,integer,integer,numeric,text) from public, anon, authenticated;
grant execute on function public.ingest_lender_monthly_report(uuid,date,numeric,numeric,integer,integer,numeric,text) to service_role;
