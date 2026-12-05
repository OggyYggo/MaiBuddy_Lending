"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { ArrowRight, Check, CircleDollarSign, Menu, X } from "lucide-react"
import type { RepaymentStyle } from "@/lib/loan/types"
import { buildEstimate } from "@/lib/loan/estimate"
import { clientConfig, formatMonthlyRate } from "@/lib/client-config"
import { ClientBrandMark } from "@/components/brand/client-brand-mark"

const money = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" })
const styles: { value: RepaymentStyle; label: string }[] = [
  { value: "EQUAL_PRINCIPAL", label: "Installment" },
  { value: "LUMP_SUM", label: "Lump sum" },
]

export function SiteHeader() {
  const [open, setOpen] = useState(false)
  return <header className="landing-header-entrance bg-brand-deep text-white">
    <div className="mx-auto flex max-w-[1200px] items-center justify-between px-5 py-[18px] sm:px-6">
      <Link href="/" className="flex items-center gap-3" aria-label={`${clientConfig.name} home`}>
        <span className="flex h-[34px] w-[34px] items-center justify-center rounded-xl bg-primary text-white"><ClientBrandMark size={22} /></span>
        <span className="font-semibold tracking-tight">
          {clientConfig.id === "ben" ? <>
            <span className="sm:hidden">{clientConfig.shortName}</span>
            <span className="hidden sm:inline">{clientConfig.name}</span>
          </> : clientConfig.shortName}
        </span>
      </Link>
      <nav aria-label="Main navigation" className="hidden items-center gap-7 text-sm text-blue-100 md:flex">
        <a href="#how" className="landing-nav-link hover:text-white">How it works</a><a href="#schedule" className="landing-nav-link hover:text-white">Schedule</a><a href="#faq" className="landing-nav-link hover:text-white">FAQ</a><Link href="/login" className="landing-nav-link hover:text-white">Log in</Link>
      </nav>
      <div className="flex items-center gap-3">
        <Link href="/apply" className="landing-primary-action rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:brightness-110">Apply now</Link>
        <details className="relative md:hidden" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary aria-label={open ? "Close navigation menu" : "Open navigation menu"} className="list-none rounded-lg border border-white/20 p-2"><span className="sr-only">Navigation menu</span>{open ? <X size={20} /> : <Menu size={20} />}</summary>
          <nav aria-label="Mobile navigation" className="absolute right-0 top-12 z-20 grid min-w-48 gap-1 rounded-xl border border-border bg-white p-2 text-brand-deep shadow-xl">
            <a onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 hover:bg-muted" href="#how">How it works</a><a onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 hover:bg-muted" href="#schedule">Schedule</a><a onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 hover:bg-muted" href="#faq">FAQ</a><Link onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 hover:bg-muted" href="/login">Log in</Link>
          </nav>
        </details>
      </div>
    </div>
  </header>
}

export function LoanCalculator({ amount, setAmount, months, setMonths, style, setStyle }: {
  amount: number; setAmount: (value: number) => void; months: number; setMonths: (value: number) => void; style: RepaymentStyle; setStyle: (value: RepaymentStyle) => void
}) {
  const estimate = useMemo(() => buildEstimate({ amount, months, style }), [amount, months, style])
  const styleLabel = style === "EQUAL_PRINCIPAL" ? "First installment" : "Payment at maturity"
  return <section id="calculator" aria-labelledby="calculator-title" className="landing-calculator-entrance rounded-3xl bg-white p-5 text-foreground shadow-2xl shadow-slate-950/20 sm:p-7">
    <div className="flex items-start justify-between"><div><p className="text-sm font-medium text-muted-foreground">Plan your loan</p><h2 id="calculator-title" className="mt-1 text-xl font-bold">Payment calculator</h2></div><span className="rounded-xl bg-primary-soft p-3 text-primary-ink"><CircleDollarSign /></span></div>
    <div className="mt-6 space-y-5">
      <div><div className="mb-2 flex items-center justify-between"><label htmlFor="loan-amount" className="text-sm font-semibold">Loan amount</label><span className="text-sm font-semibold tabular-nums">{money.format(amount)}</span></div><input aria-label="Loan amount slider" aria-valuetext={money.format(amount)} type="range" min="1000" max="100000" step="1000" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-full accent-primary"/><div className="mt-2 flex items-center gap-2 rounded-xl border border-input-strong px-3"><span aria-hidden="true" className="text-muted-foreground">₱</span><input id="loan-amount" aria-label="Exact loan amount" className="w-full py-2.5 text-sm outline-none tabular-nums" type="number" min="1000" max="100000" step="100" inputMode="numeric" value={amount} onChange={(e) => setAmount(Math.max(1000, Math.min(100000, Number(e.target.value) || 1000)))} /></div></div>
      <div><div className="mb-2 flex items-center justify-between"><label htmlFor="loan-months" className="text-sm font-semibold">Repayment term</label><span className="text-sm font-semibold">{months} months</span></div><input id="loan-months" aria-valuetext={`${months} months`} type="range" min="1" max="12" step="1" value={months} onChange={(e) => setMonths(Number(e.target.value))} className="w-full accent-primary"/><div className="flex justify-between text-xs text-muted-foreground"><span>1 month</span><span>12 months</span></div></div>
      <fieldset><legend className="mb-2 text-sm font-semibold">Repayment style</legend><div className="grid gap-2">{styles.map((item) => <label key={item.value} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm ${style === item.value ? "border-primary bg-primary-soft text-primary-ink" : "border-border"}`}><input type="radio" name="landing-style" checked={style === item.value} onChange={() => setStyle(item.value)} className="accent-primary"/>{item.label}</label>)}</div></fieldset>
      <div aria-live="polite" className="min-h-[180px] rounded-2xl bg-primary-soft p-4 sm:p-5"><p className="text-sm font-semibold text-primary-ink">{styleLabel}</p><p className="mt-1 text-3xl font-bold tracking-tight text-primary-ink tabular-nums">{money.format(estimate.firstPayment.toNumber())}</p><p className="mt-1 min-h-5 text-xs text-muted-foreground">{style === "EQUAL_PRINCIPAL" ? "Principal is divided across monthly installments; payments decrease as the balance falls." : `One lump-sum payment after ${months} months.`}</p><div className="mt-4 grid grid-cols-2 gap-3 border-t border-primary/10 pt-3 text-sm"><div><span className="block text-xs text-muted-foreground">Total interest</span><strong className="mt-1 block tabular-nums">{money.format(estimate.totalInterest.toNumber())}</strong></div><div><span className="block text-xs text-muted-foreground">Total to repay</span><strong className="mt-1 block tabular-nums">{money.format(estimate.totalRepay.toNumber())}</strong></div></div></div>
      <Link href={`/apply?amount=${amount}&term=${months}&style=${style}`} className="landing-primary-action flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white hover:brightness-110">Apply for {money.format(amount)} <ArrowRight size={17}/></Link>
      <p className="text-center text-xs leading-5 text-muted-foreground">Estimate only. Your final terms are shown on your offer before you accept.</p>
    </div>
  </section>
}

export function Hero({ amount, setAmount, months, setMonths, style, setStyle }: Parameters<typeof LoanCalculator>[0]) {
  return <section className="landing-hero relative overflow-hidden bg-brand-deep pb-20 pt-10 text-white sm:pb-24"><span aria-hidden="true" className="landing-hero-orb landing-hero-orb-primary landing-orb"/><span aria-hidden="true" className="landing-hero-orb landing-hero-orb-secondary landing-orb landing-orb-secondary"/><div className="relative z-10 mx-auto grid max-w-[1200px] items-center gap-10 px-5 sm:px-6 lg:grid-cols-[1.04fr_.96fr] lg:gap-14"><div><span className="landing-hero-entrance landing-hero-pill inline-flex rounded-full bg-brand-deep-2 px-3 py-1.5 text-xs font-semibold tracking-wide text-primary-light">PERSONAL LOANS · {formatMonthlyRate().toUpperCase()} PER MONTH, DIMINISHING</span><h1 className="landing-hero-entrance landing-hero-title mt-6 max-w-2xl text-[36px] font-bold leading-[1.08] tracking-tight sm:text-5xl lg:text-[54px]">{clientConfig.tagline || clientConfig.name}</h1><p className="landing-hero-entrance landing-hero-lead mt-5 max-w-xl text-base leading-7 text-blue-100 sm:text-lg">Choose an amount and repayment plan, then send your details to our team for review.</p><ul className="landing-hero-entrance landing-hero-checks mt-7 space-y-3 text-sm text-blue-50">{["Clear estimates before you apply", "Two repayment styles to choose from", "Staff review every application"].map((item) => <li key={item} className="flex items-center gap-3"><span className="rounded-full bg-white/10 p-1"><Check size={14}/></span>{item}</li>)}</ul></div><LoanCalculator {...{ amount, setAmount, months, setMonths, style, setStyle }}/></div></section>
}

export function KeyFacts() { return <section aria-label="Loan facts" className="landing-scroll-reveal relative z-10 mx-auto -mt-9 grid max-w-[1120px] gap-px overflow-hidden rounded-2xl border border-border bg-border shadow-lg sm:grid-cols-3">{[[`${formatMonthlyRate()} a month`, "Interest is calculated on the remaining balance."], ["3 steps", "Choose a loan, apply, then wait for staff review."], ["No compounding", "The estimate uses simple monthly interest." ]].map(([title, desc]) => <div key={title} className="bg-white px-5 py-5 text-center"><p className="text-xl font-bold text-primary">{title}</p><p className="mt-1 text-sm text-muted-foreground">{desc}</p></div>)}</section> }

export function HowItWorks() { const items = [["01", "Pick amount and term.", "Use the calculator to compare an amount, term and repayment style."], ["02", "Apply with your details.", "Send your contact details and loan request through the secure application form."], ["03", "Get a decision from staff, then repay.", "Our team reviews your request and contacts you by phone about next steps."]]; return <section id="how" className="mx-auto max-w-[1120px] px-5 py-20 sm:px-6"><p className="text-sm font-semibold uppercase tracking-wider text-primary">The process</p><h2 className="landing-scroll-reveal mt-2 text-3xl font-bold tracking-tight sm:text-4xl">How it works</h2><div className="mt-8 grid gap-4 md:grid-cols-3">{items.map(([n,title,desc]) => <article key={n} className="landing-scroll-reveal landing-how-card rounded-2xl border border-border bg-white p-6"><span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft font-bold text-primary-ink">{n}</span><h3 className="mt-5 text-lg font-semibold">{title}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{desc}</p></article>)}</div></section> }

export function SchedulePreview({ amount, months, style }: { amount: number; months: number; style: RepaymentStyle }) { const estimate = useMemo(() => buildEstimate({ amount, months, style }), [amount, months, style]); return <section id="schedule" className="bg-muted py-16"><div className="mx-auto max-w-[1120px] px-5 sm:px-6"><p className="text-sm font-semibold uppercase tracking-wider text-primary">Payment breakdown</p><h2 className="landing-scroll-reveal mt-2 text-3xl font-bold tracking-tight">Your schedule, month by month</h2><p className="mt-2 text-muted-foreground">Estimated payments for {money.format(amount)} over {months} months. Your selected repayment style is reflected below.</p><div className="landing-scroll-reveal mt-7 overflow-x-auto rounded-2xl border border-border bg-white"><table className="w-full min-w-[620px] border-collapse text-right text-sm tabular-nums"><thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3 text-left">Month</th><th className="px-4 py-3">Interest</th><th className="px-4 py-3">Principal</th><th className="bg-primary-ink px-4 py-3 text-white">Payment</th><th className="px-4 py-3">Balance after</th></tr></thead><tbody>{estimate.rows.map((row) => <tr key={row.month} className="border-t border-border"><td className="px-4 py-3 text-left">{row.month}</td><td className="px-4 py-3">{money.format(row.interest.toNumber())}</td><td className="px-4 py-3">{money.format(row.principal.toNumber())}</td><td className="bg-primary-soft px-4 py-3 font-semibold text-primary-ink">{money.format(row.payment.toNumber())}</td><td className="px-4 py-3">{money.format(Math.max(0, row.balance.toNumber()))}</td></tr>)}</tbody></table></div></div></section> }

export function Faq() { const questions = [["What documents will I need?", "Please do not upload documents on this form. Staff will contact you during review if supporting documents are needed."], ["What happens if a payment is late?", "Any applicable late payment charge will be explained in your final loan offer. Contact our team if you expect difficulty making a payment."], ["Can I pay early?", "Please ask staff to confirm the early payment process and any applicable terms before accepting an offer."], ["Is this estimate a loan offer?", "No. This estimate is for guidance. Staff will review your application and confirm any offer and final terms with you."]]; return <section id="faq" className="landing-faq mx-auto max-w-[900px] px-5 py-20 sm:px-6"><p className="text-sm font-semibold uppercase tracking-wider text-primary">Questions</p><h2 className="landing-scroll-reveal mt-2 text-3xl font-bold tracking-tight">Frequently asked questions</h2><div className="mt-7 divide-y divide-border rounded-2xl border border-border bg-white px-5">{questions.map(([question,answer]) => <details key={question} className="group py-4"><summary className="cursor-pointer list-none font-semibold marker:content-none">{question}<span className="float-right text-primary">+</span></summary><p className="mt-3 pr-8 text-sm leading-6 text-muted-foreground">{answer}</p></details>)}</div></section> }

export function CtaBand() { return <section className="landing-cta bg-primary px-5 py-14 text-center text-white"><h2 className="text-3xl font-bold tracking-tight">Ready to take the next step?</h2><p className="mx-auto mt-3 max-w-xl text-white/90">Share your request with our team. We’ll review it and contact you about what happens next.</p><Link href="/apply" className="landing-primary-action mt-6 inline-flex min-h-12 items-center gap-2 rounded-xl bg-white px-5 py-3 font-semibold text-primary-ink hover:bg-primary-soft">Start your application <ArrowRight size={17}/></Link></section> }

export function SiteFooter() { return <footer className="bg-brand-deep text-blue-100"><div className="mx-auto flex max-w-[1120px] flex-col gap-3 px-5 py-8 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"><div><p className="font-semibold text-white">{clientConfig.name}</p><p className="mt-1 text-xs text-blue-200">© {new Date().getFullYear()} {clientConfig.name}</p></div><p className="max-w-xl text-xs leading-5">Loan estimates are informational only. Application approval and final terms are subject to staff review.</p></div></footer> }

export function LandingPage() { const [amount, setAmount] = useState(20000); const [months, setMonths] = useState(6); const [style, setStyle] = useState<RepaymentStyle>("EQUAL_PRINCIPAL"); return <><SiteHeader/><main><Hero {...{amount,setAmount,months,setMonths,style,setStyle}}/><div className="mx-auto max-w-[1120px] px-5 sm:px-6"><KeyFacts/></div><HowItWorks/><SchedulePreview amount={amount} months={months} style={style}/><Faq/><CtaBand/></main><SiteFooter/></> }
