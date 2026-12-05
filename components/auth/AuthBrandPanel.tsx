import { BarChart3, CircleDollarSign, CreditCard, Users } from "lucide-react"
import { clientConfig } from "@/lib/client-config"
import { ClientBrandMark } from "@/components/brand/client-brand-mark"

const features = [
  { Icon: Users, text: "Borrowers and applications" },
  { Icon: CreditCard, text: "Payments and ledger" },
  { Icon: BarChart3, text: "Collections and reports" },
]

function DecorativeChart() {
  return <svg aria-hidden="true" viewBox="0 0 184 64" className="h-16 w-48 opacity-90">
    <rect x="4" y="34" width="18" height="26" rx="4" fill="var(--brand-deep-2)" />
    <rect x="31" y="23" width="18" height="37" rx="4" fill="var(--brand-deep-2)" />
    <rect x="58" y="29" width="18" height="31" rx="4" fill="var(--brand-deep-2)" />
    <rect x="85" y="13" width="18" height="47" rx="4" fill="var(--brand-deep-2)" />
    <rect x="112" y="20" width="18" height="40" rx="4" fill="var(--brand-deep-2)" />
    <rect x="139" y="5" width="18" height="55" rx="4" fill="var(--primary)" />
    <path d="m4 27 31-10 31 5 29-12 27 4 29-12" fill="none" stroke="var(--primary-light)" strokeLinecap="round" strokeWidth="2" />
  </svg>
}

export function AuthBrandPanel() {
  return <aside className="hidden min-h-dvh flex-1 flex-col justify-between bg-brand-deep px-10 py-10 text-white lg:flex lg:px-12 lg:py-12 xl:px-16 xl:py-14">
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary">{clientConfig.logoPath ? <ClientBrandMark size={32}/> : <CircleDollarSign aria-hidden="true" size={25} />}</span>
      <span className="text-[22px] font-extrabold tracking-tight">{clientConfig.name}</span>
    </div>
    <div className="my-10 max-w-[520px] self-center">
      <span className="inline-flex rounded-full bg-brand-deep-2 px-3.5 py-2 text-[13px] font-bold tracking-[.06em] text-primary-light">STAFF WORKSPACE</span>
      <h2 className="mt-6 text-4xl font-extrabold leading-[1.1] tracking-tight xl:text-[46px]">Run every loan from one place.</h2>
      <p className="mt-5 text-lg leading-8 text-primary-light">Review applications, record payments and follow up on overdue loans in one secure workspace.</p>
      <ul className="mt-8 space-y-4">{features.map(({ Icon, text }) => <li key={text} className="flex items-center gap-4"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-deep-2 text-primary-light"><Icon aria-hidden="true" size={22} /></span><span className="text-[17px] font-semibold">{text}</span></li>)}</ul>
    </div>
    <div className="flex items-end justify-between gap-4"><p className="max-w-[270px] text-sm leading-6 text-primary-light">Staff access only.</p><DecorativeChart /></div>
  </aside>
}
