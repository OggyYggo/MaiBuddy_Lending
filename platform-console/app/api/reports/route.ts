import { createDecipheriv } from 'node:crypto';
import { z } from 'zod';
import Decimal from 'decimal.js';
import { supabaseService } from '@/lib/supabase/server';
import { isFreshTimestamp, matchesReportSignature } from '@/lib/report-security';
const money=z.union([z.string(),z.number().finite()]).transform((value,ctx)=>{
  try { const amount=new Decimal(String(value));if(!amount.isFinite()||amount.isNegative()||amount.greaterThan('999999999999.99')||amount.decimalPlaces()>2){ctx.addIssue({code:'custom',message:'Expected a nonnegative amount with at most two decimal places'});return z.NEVER;}return amount.toFixed(2); }
  catch {ctx.addIssue({code:'custom',message:'Invalid amount'});return z.NEVER;}
});
const schema=z.object({period_start:z.string().regex(/^\d{4}-\d{2}-01$/).refine(value=>!Number.isNaN(Date.parse(`${value}T00:00:00Z`))&&new Date(`${value}T00:00:00Z`).toISOString().slice(0,10)===value),collected:money,excluded:money.default('0.00'),active_loans:z.number().int().nonnegative(),active_borrowers:z.number().int().nonnegative(),overdue_amount:money.default('0.00'),app_version:z.string().max(40).nullable().optional()}).strict();
function decryptSecret(value:string) {
  const raw=process.env.PLATFORM_SECRET_ENCRYPTION_KEY;if(!raw) throw new Error('Missing encryption key');
  const key=Buffer.from(raw,'base64');if(key.length!==32) throw new Error('Invalid encryption key');
  const [iv,tag,data]=value.split('.');const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(iv,'base64url'));
  decipher.setAuthTag(Buffer.from(tag,'base64url'));return Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]);
}
function currentManilaMonth() { const p=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit'}).formatToParts(new Date());return `${p.find(x=>x.type==='year')!.value}-${p.find(x=>x.type==='month')!.value}-01`; }
export async function POST(request:Request) {
  const lenderId=request.headers.get('x-lender-id'),timestamp=request.headers.get('x-timestamp'),signature=request.headers.get('x-signature');
  if(!lenderId||!timestamp||!signature) return Response.json({error:'Unauthorized'},{status:401});
  if(!isFreshTimestamp(timestamp)) return Response.json({error:'Unauthorized'},{status:401});
  const raw=await request.text();if(raw.length>32768) return Response.json({error:'Payload too large'},{status:413});
  let data:z.infer<typeof schema>;try{data=schema.parse(JSON.parse(raw));}catch{return Response.json({error:'Invalid report payload'},{status:400});}
  if(data.period_start>currentManilaMonth()) return Response.json({error:'Report month cannot be in the future'},{status:400});
  const db=supabaseService(),{data:lender,error}=await db.from('lenders').select('api_secret_encrypted,status').eq('id',lenderId).maybeSingle();
  if(error||!lender||lender.status==='ended') return Response.json({error:'Unauthorized'},{status:401});
  try { if(!matchesReportSignature(decryptSecret(lender.api_secret_encrypted),timestamp,raw,signature)) return Response.json({error:'Unauthorized'},{status:401}); }
  catch{return Response.json({error:'Unauthorized'},{status:401});}
  const {error:saveError}=await db.rpc('ingest_lender_monthly_report',{p_lender_id:lenderId,p_period_start:data.period_start,p_collected:data.collected,p_excluded:data.excluded,p_active_loans:data.active_loans,p_active_borrowers:data.active_borrowers,p_overdue_amount:data.overdue_amount,p_app_version:data.app_version??null});
  if(saveError) return Response.json({error:'Could not save report'},{status:500});
  return Response.json({ok:true},{status:201});
}
