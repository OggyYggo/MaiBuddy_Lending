import Decimal from 'decimal.js';
import type { Invoice, Lender, Report } from './types';
export function getSampleData() {
  const lenders:Lender[]=[{id:'cebu',name:'Cebu Quick Lending',status:'active',fee_rate:'0.0050',latest_version_seen:'1.5.0'},{id:'delacruz',name:'Dela Cruz Lending',status:'active',fee_rate:'0.0050',latest_version_seen:'1.5.0'},{id:'reyes',name:'Reyes Micro Loans',status:'active',fee_rate:'0.0050',latest_version_seen:'1.4.2'}];
  const reports:Report[]=lenders.map((l,i)=>({lender_id:l.id,period_start:'2026-10-01',collected:['820000','640000','424000'][i],excluded:'0.00',active_loans:[82,64,42][i],active_borrowers:[70,55,39][i],overdue_amount:['12000','8500','6000'][i],app_version:['1.5.0','1.5.0','1.4.2'][i],received_at:'2026-11-01T15:02:00+08:00'}));
  const invoices:Invoice[]=[{lender_id:'cebu',period_start:'2026-10-01',basis_amount:'820000',fee_rate:'0.0050',fee_amount:'4100.00',status:'paid',issued_at:'2026-11-02T00:00:00Z',note:null},{lender_id:'delacruz',period_start:'2026-10-01',basis_amount:'640000',fee_rate:'0.0050',fee_amount:'3200.00',status:'issued',issued_at:'2026-11-30T00:00:00Z',note:null},{lender_id:'reyes',period_start:'2026-10-01',basis_amount:'424000',fee_rate:'0.0050',fee_amount:'2120.00',status:'draft',issued_at:null,note:null}];
  for(const [month,fee] of [['2026-05-01','3100'],['2026-06-01','4800'],['2026-07-01','6200'],['2026-08-01','7500'],['2026-09-01','8400']] as const) invoices.push({lender_id:'cebu',period_start:month,basis_amount:new Decimal(fee).div('0.005').toFixed(2),fee_rate:'0.0050',fee_amount:`${fee}.00`,status:'paid',issued_at:null,note:null});
  return {lenders,reports,invoices};
}
