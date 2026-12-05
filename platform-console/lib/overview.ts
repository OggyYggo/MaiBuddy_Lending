import { buildOverview } from './overview-core';
import { getSampleData } from './sample-data';
import type { Invoice, Lender, Report } from './types';
import { supabaseServer } from './supabase/server';
export async function getOverview(period?:string) {
  const sample=process.env.NEXT_PUBLIC_SAMPLE_DATA==='true';
  if(sample) return buildOverview({period:period??'2026-10',...getSampleData(),latestVersion:'1.5.0',sample:true,now:new Date('2026-12-05T00:00:00Z')});
  const supabase=await supabaseServer();
  const [{data:lenders,error:lErr},{data:reports,error:rErr},{data:invoices,error:iErr},{data:settings,error:sErr}]=await Promise.all([
    supabase.from('lenders').select('id,name,status,fee_rate,latest_version_seen'),supabase.from('lender_monthly_reports').select('lender_id,period_start,collected,excluded,active_loans,active_borrowers,overdue_amount,app_version,received_at').order('period_start'),supabase.from('fee_invoices').select('lender_id,period_start,basis_amount,fee_rate,fee_amount,status,issued_at,note').order('period_start'),supabase.from('platform_settings').select('latest_app_version').eq('id',true).maybeSingle()
  ]);
  if(lErr||rErr||iErr||sErr) throw new Error('Could not load platform overview data.');
  const allReports=(reports??[]) as Report[],latest=allReports.map(r=>r.period_start).sort().at(-1);
  return buildOverview({period:period??latest??new Date().toISOString().slice(0,7),lenders:(lenders??[]) as Lender[],reports:allReports,invoices:(invoices??[]) as Invoice[],latestVersion:settings?.latest_app_version??'1.0.0'});
}
