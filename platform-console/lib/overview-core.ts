import Decimal from 'decimal.js';
import type { Invoice, Lender, OverviewData, Report } from './types';

export function monthStart(value: string | Date) {
  const d = typeof value === 'string' ? new Date(`${value.slice(0,7)}-01T00:00:00Z`) : new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), 1));
  return d.toISOString().slice(0,10);
}
export function shiftMonth(period: string, amount: number) {
  const d = new Date(`${period.slice(0,7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth()+amount); return d.toISOString().slice(0,10);
}
export function formatMonth(period: string) { return new Intl.DateTimeFormat('en-PH',{month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(`${period.slice(0,7)}-01T00:00:00Z`)); }
export function calculateFee(collected:string,rate:string){return new Decimal(collected).mul(rate).toDecimalPlaces(2,Decimal.ROUND_HALF_UP).toFixed(2);}

export function buildOverview(input: { period: string; lenders: Lender[]; reports: Report[]; invoices: Invoice[]; latestVersion: string; sample?: boolean; now?: Date }): OverviewData {
  const selected=monthStart(input.period), previous=shiftMonth(selected,-1), active=input.lenders.filter(l=>l.status==='active');
  const reportFor=(id:string,month:string)=>input.reports.find(r=>r.lender_id===id&&r.period_start===month);
  const invoiceFor=(id:string,month:string)=>input.invoices.find(i=>i.lender_id===id&&i.period_start===month);
  const feesFor=(month:string)=>input.invoices.filter(i=>i.period_start===month&&i.status!=='waived').reduce((s,i)=>s.plus(i.fee_amount),new Decimal(0));
  const sumReports=(month:string,key:'collected'|'excluded'|'overdue_amount')=>input.reports.filter(r=>r.period_start===month).reduce((s,r)=>s.plus(r[key]),new Decimal(0));
  const selectedReports=input.reports.filter(r=>r.period_start===selected), collected=sumReports(selected,'collected'), prev=sumReports(previous,'collected');
  const open=input.invoices.filter(i=>i.period_start<=selected&&['draft','issued'].includes(i.status));
  const openTotal=open.reduce((s,i)=>s.plus(i.fee_amount),new Decimal(0)), now=input.now??new Date();
  const attention: OverviewData['attention']=[];
  for(const lender of active) {
    const report=reportFor(lender.id,selected), inv=invoiceFor(lender.id,selected);
    if(inv?.status==='issued'&&inv.issued_at&&now.getTime()-new Date(inv.issued_at).getTime()>3*86400000)
      attention.push({lenderId:lender.id,name:lender.name,title:'Unpaid',detail:`Invoice issued ${Math.floor((now.getTime()-new Date(inv.issued_at).getTime())/86400000)} days ago, still unpaid`,tag:'Unpaid'});
    const deadline=new Date(`${shiftMonth(selected,1)}T00:00:00Z`); deadline.setUTCDate(4);
    if(now>=deadline&&!report) attention.push({lenderId:lender.id,name:lender.name,title:'No report',detail:`No report received for ${formatMonth(selected)}`,tag:'No report'});
    const version=input.reports.filter(r=>r.lender_id===lender.id).sort((a,b)=>b.period_start.localeCompare(a.period_start))[0]?.app_version;
    if(version&&version!==input.latestVersion) attention.push({lenderId:lender.id,name:lender.name,title:'Old version',detail:`Running v${version}, latest is v${input.latestVersion}`,tag:'Old version'});
    const before=reportFor(lender.id,previous);
    if(report&&before&&new Decimal(before.collected).gt(0)&&new Decimal(report.collected).lt(new Decimal(before.collected).mul('0.85'))) {
      const decline=new Decimal(1).minus(new Decimal(report.collected).div(before.collected)).mul(100).toDecimalPlaces(0,Decimal.ROUND_HALF_UP);
      attention.push({lenderId:lender.id,name:lender.name,title:'Check in',detail:`Collections down ${decline}% vs ${formatMonth(previous)}`,tag:'Check in'});
    }
    if(inv&&['issued','paid'].includes(inv.status)&&inv.note?.includes('Report changed after invoice')) attention.push({lenderId:lender.id,name:lender.name,title:'Changed',detail:'Report changed after invoice was issued',tag:'Changed'});
  }
  const rows=active.map(l=>{const r=reportFor(l.id,selected),i=invoiceFor(l.id,selected);return{id:l.id,name:l.name,collected:r?.collected??'0',excluded:r?.excluded??'0',fee:i?.fee_amount??'0',status:i?.status??'No report'}}).sort((a,b)=>new Decimal(b.collected).cmp(a.collected));
  const latestPeriod=input.reports.map(r=>r.period_start).sort().at(-1)??null, fees=feesFor(selected);
  const chart=Array.from({length:6},(_,idx)=>shiftMonth(selected,idx-5)).map(month=>({month:formatMonth(month),fee:feesFor(month).toFixed(2),collected:sumReports(month,'collected').toFixed(2)}));
  const trend=prev.isZero()?null:collected.minus(prev).div(prev).mul(100).toDecimalPlaces(1,Decimal.ROUND_HALF_UP).toNumber();
  const feeRates=new Set(active.map(l=>new Decimal(l.fee_rate).toFixed(4)));
  return {selectedPeriod:selected,latestPeriod,noReports:input.reports.length===0,sample:!!input.sample,cards:{feeIncome:fees.toFixed(2),unpaidFees:openTotal.toFixed(2),openInvoices:open.length,activeLenders:active.length,reportedLenders:new Set(selectedReports.map(r=>r.lender_id)).size,collected:collected.toFixed(2),previousCollected:prev.toFixed(2),trendPercent:trend,activeLoans:selectedReports.reduce((s,r)=>s+r.active_loans,0),activeBorrowers:selectedReports.reduce((s,r)=>s+r.active_borrowers,0),overdue:sumReports(selected,'overdue_amount').toFixed(2),excluded:sumReports(selected,'excluded').toFixed(2),feeHelper:feeRates.size===1?`Based on ${new Decimal([...feeRates][0]).mul(100).toFixed(2)}% of collections`:'Based on each lender\'s rate'},chart,lenderRows:rows,attention};
}
