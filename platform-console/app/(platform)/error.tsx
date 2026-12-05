'use client';
export default function PlatformError({retry}:{error:Error;retry:()=>void}){
 return <div className="main-content"><div role="alert" style={{padding:16,border:'1px solid var(--danger)',background:'var(--danger-bg)',color:'var(--danger)',borderRadius:10,display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}><span>Could not load the overview. Try again.</span><button onClick={retry} style={{border:'1px solid var(--danger)',borderRadius:7,padding:'7px 10px',background:'white',color:'var(--danger)',fontWeight:600}}>Try again</button></div></div>;
}
