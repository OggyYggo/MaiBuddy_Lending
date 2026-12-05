'use client';
import {useRouter,useSearchParams} from 'next/navigation';
import {Download} from 'lucide-react';
import type {OverviewData} from '@/lib/types';
export function OverviewControls({data}:{data:OverviewData}){
 const router=useRouter(),params=useSearchParams();
 const amount=(value:string)=>{const [whole,fraction='']=value.split('.');return `${whole}.${(fraction+'00').slice(0,2)}`};
 function exportCsv(){const rows=[['Lender','Collected','Excluded','Fee','Status'],...data.lenderRows.map(x=>[x.name,amount(x.collected),amount(x.excluded),amount(x.fee),x.status])];const csv=rows.map(row=>row.map(value=>`"${String(value).replaceAll('"','""')}"`).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`maibuddy-platform-${data.selectedPeriod.slice(0,7)}.csv`;a.click();URL.revokeObjectURL(url);}
 const nowParts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit'}).formatToParts(new Date()),thisMonth=`${nowParts.find(x=>x.type==='year')!.value}-${nowParts.find(x=>x.type==='month')!.value}`;
 const months=Array.from({length:24},(_,i)=>{const d=new Date(`${thisMonth}-01T00:00:00Z`);d.setUTCMonth(d.getUTCMonth()-i);return d.toISOString().slice(0,7)});if(!months.includes(data.selectedPeriod.slice(0,7)))months.push(data.selectedPeriod.slice(0,7));
 return <div style={{display:'flex',gap:10,alignItems:'center'}}><label htmlFor="period" style={{fontSize:12,color:'var(--muted-foreground)'}}>Period</label><select id="period" value={data.selectedPeriod.slice(0,7)} onChange={e=>{const next=new URLSearchParams(params.toString());next.set('period',e.target.value);router.push(`/?${next}`)}} style={{height:40,border:'1px solid var(--border)',background:'white',borderRadius:8,padding:'0 10px',color:'var(--foreground)'}}>{months.map(m=><option key={m} value={m}>{new Intl.DateTimeFormat('en-PH',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${m}-01T00:00:00Z`))}</option>)}</select><button onClick={exportCsv} style={{height:40,border:'1px solid var(--border)',background:'white',borderRadius:8,padding:'0 12px',display:'flex',alignItems:'center',gap:7,fontWeight:600,color:'var(--brand-deep)'}}><Download size={16}/> <span className="hide-mobile">Export</span></button></div>
}
