import {redirect} from 'next/navigation';
import {PlatformShell} from '@/components/platform-shell';
import {supabaseServer} from '@/lib/supabase/server';
export default async function Layout({children}:{children:React.ReactNode}){
 let openInvoices=process.env.NEXT_PUBLIC_SAMPLE_DATA==='true'?2:0;
 if(process.env.NEXT_PUBLIC_SAMPLE_DATA!=='true'){
  let db;try{db=await supabaseServer();}catch{redirect('/login');}
  const {data:{user}}=await db.auth.getUser();if(!user) redirect('/login');
  const {data:owner}=await db.from('platform_owners').select('user_id').eq('user_id',user.id).maybeSingle();if(!owner) redirect('/login?error=owner');
  const {data:assurance}=await db.auth.mfa.getAuthenticatorAssuranceLevel();if(assurance?.currentLevel!=='aal2') redirect('/login?mfa=required');
  const {count}=await db.from('fee_invoices').select('id',{count:'exact',head:true}).in('status',['draft','issued']);openInvoices=count??0;
 }
 return <PlatformShell openInvoices={openInvoices}>{children}</PlatformShell>;
}
