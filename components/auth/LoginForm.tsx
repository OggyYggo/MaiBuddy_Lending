"use client"

import Link from "next/link"
import { clientConfig } from "@/lib/client-config"
import { ClientBrandMark } from "@/components/brand/client-brand-mark"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { ArrowLeft, CircleDollarSign, Loader2, Mail } from "lucide-react"
import { AuthAlert } from "@/components/auth/AuthAlert"
import { PasswordInput } from "@/components/auth/PasswordInput"
import { LAST_ADMIN_ACTIVITY_KEY } from "@/lib/admin-session"
import { noticeCopy, noticeFromAuthError, noticeFromReason, type LoginNotice } from "@/lib/auth/login-errors"
import { loginSchema, type LoginInput } from "@/lib/validations"
import { createClient } from "@/utils/supabase/client"

const labelClass = "block text-[15px] font-bold text-foreground"
const emailInputClass = "h-[54px] w-full rounded-xl border-[1.5px] bg-white pl-11 pr-3.5 text-base text-foreground outline-none focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-ring focus-visible:outline-offset-2"

function alertKind(notice: LoginNotice): "error" | "warning" | "info" {
  if (notice.kind === "locked" || notice.kind === "inactive") return "warning"
  if (notice.kind === "expired") return "info"
  return "error"
}

export function LoginForm({ initialReason }: { initialReason: string | null }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [notice, setNotice] = useState<LoginNotice | null>(() => noticeFromReason(initialReason))
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({})
  const [loading, setLoading] = useState(false)
  const router = useRouter()
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (initialReason === null) return
    const url = new URL(window.location.href)
    url.searchParams.delete("error")
    window.history.replaceState(null, "", url)
    if (noticeFromReason(initialReason)?.kind === "inactive") {
      try {
        void createClient().auth.signOut({ scope: "local" })
      } catch (error) {
        console.error("Could not clear the inactive local session.", error instanceof Error ? error.message : "Unknown error")
      }
    }
  }, [initialReason])

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNotice(null)
    setFieldErrors({})
    const input: LoginInput = { email, password }
    const validation = loginSchema.safeParse(input)
    if (!validation.success) {
      const errors: { email?: string; password?: string } = {}
      for (const issue of validation.error.issues) {
        const field = issue.path[0]
        if (field === "email") errors.email = "Enter a valid email address"
        if (field === "password") errors.password = issue.message
      }
      setFieldErrors(errors)
      if (errors.email) emailRef.current?.focus()
      else if (errors.password) passwordRef.current?.focus()
      return
    }

    setLoading(true)
    try {
      const supabase = createClient()
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) {
        const mapped = noticeFromAuthError(error)
        setNotice(mapped)
        if (mapped.kind === "invalid") {
          setPassword("")
          passwordRef.current?.focus()
        }
        if (mapped.kind === "unknown") {
          console.error("Unexpected Supabase sign-in error:", { status: error.status, code: error.code, message: error.message })
        }
        setLoading(false)
        return
      }

      window.localStorage.setItem(LAST_ADMIN_ACTIVITY_KEY, String(Date.now()))
      router.replace("/dashboard")
      router.refresh()
    } catch (error) {
      const mapped = noticeFromAuthError({ message: error instanceof Error ? error.message : "" })
      setNotice(mapped)
      if (mapped.kind === "unknown") {
        console.error("Unexpected login error:", error instanceof Error ? error.message : "Unknown error")
      }
      setLoading(false)
    }
  }

  const emailErrorId = fieldErrors.email ? "email-error" : undefined
  const passwordErrorId = fieldErrors.password ? "password-error" : undefined

  return <main className="flex min-h-dvh flex-1 flex-col bg-background">
      <div className="relative overflow-hidden bg-brand-deep px-6 pb-16 pt-7 text-white lg:hidden">
      <Link href="/" className="inline-flex items-center gap-2.5" aria-label={`${clientConfig.name} home`}><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary">{clientConfig.logoPath ? <ClientBrandMark size={30}/> : <CircleDollarSign size={23}/>}</span><span className="text-xl font-extrabold">{clientConfig.name}</span></Link>
      <h1 className="mt-7 text-[32px] font-extrabold leading-tight tracking-tight">{clientConfig.id === "ben" ? clientConfig.name : "Sign in"}</h1>
      {clientConfig.id === "ben" && <p className="mt-2 font-semibold">Staff sign-in</p>}
      <p className="mt-2 max-w-[230px] text-base leading-6 text-primary-light">Manage loans, payments and collections.</p>
        <svg aria-hidden="true" viewBox="0 0 104 48" className="pointer-events-none absolute bottom-3 right-4 h-12 w-[104px] opacity-80"><rect x="2" y="25" width="12" height="21" rx="3" fill="var(--brand-deep-2)"/><rect x="21" y="17" width="12" height="29" rx="3" fill="var(--brand-deep-2)"/><rect x="40" y="21" width="12" height="25" rx="3" fill="var(--brand-deep-2)"/><rect x="59" y="10" width="12" height="36" rx="3" fill="var(--brand-deep-2)"/><rect x="78" y="2" width="12" height="44" rx="3" fill="var(--primary)"/></svg>
    </div>
    <div className="hidden px-8 pt-8 lg:block xl:px-10">
      <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-secondary-foreground hover:bg-muted hover:text-foreground"><ArrowLeft size={17}/>Back to website</Link>
    </div>
    <div className="relative z-10 mx-4 -mt-3 flex w-auto flex-col sm:mx-auto sm:w-full sm:max-w-[440px] lg:my-auto lg:mt-0 lg:flex-1 lg:justify-center lg:px-0 lg:py-8">
      <section className="rounded-3xl border border-border bg-white p-6 shadow-[0_12px_32px_rgba(15,23,42,.10)] sm:p-8 lg:rounded-[20px] lg:p-10 lg:shadow-[0_12px_40px_rgba(15,23,42,.08)]">
        <div className="mb-7 hidden lg:block"><h1 className="text-[32px] font-extrabold tracking-tight text-foreground">{clientConfig.id === "ben" ? clientConfig.name : "Sign in"}</h1>
          {clientConfig.id === "ben" && <p className="mt-2 font-semibold">Staff sign-in</p>}
          <p className="mt-2 text-base leading-6 text-secondary-foreground">Use the email and password your admin gave you.</p></div>
        {notice && <div className="mb-5"><AuthAlert kind={alertKind(notice)}>{noticeCopy(notice)}</AuthAlert></div>}
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <label htmlFor="email" className={labelClass}>Email</label>
            <div className="relative mt-2"><Mail aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-secondary-foreground"/><input ref={emailRef} id="email" name="email" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(event) => {setEmail(event.target.value);if(fieldErrors.email)setFieldErrors((current)=>({...current,email:undefined}))}} aria-invalid={Boolean(fieldErrors.email)} aria-describedby={emailErrorId} aria-required="true" className={`${emailInputClass} ${fieldErrors.email ? "border-danger" : "border-input-strong"}`}/></div>
            {fieldErrors.email && <p id="email-error" className="mt-1.5 text-sm font-semibold text-danger" role="alert">{fieldErrors.email}</p>}
          </div>
          <div>
            <label htmlFor="password" className={labelClass}>Password</label>
            <PasswordInput id="password" value={password} onChange={(value) => {setPassword(value);if(fieldErrors.password)setFieldErrors((current)=>({...current,password:undefined}))}} invalid={Boolean(fieldErrors.password)} describedBy={passwordErrorId} inputRef={passwordRef}/>
            {fieldErrors.password && <p id="password-error" className="mt-1.5 text-sm font-semibold text-danger" role="alert">{fieldErrors.password}</p>}
          </div>
          <button type="submit" disabled={loading || notice?.kind === "locked"} className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-[17px] font-extrabold text-white transition-colors hover:bg-primary-hover focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:bg-secondary-foreground disabled:opacity-100">
            {loading ? <><Loader2 aria-hidden="true" size={19} className="motion-safe:animate-spin motion-reduce:animate-none"/>Signing in...</> : "Sign in"}
          </button>
        </form>
        <div className="mt-5 space-y-2 text-center text-sm leading-5 text-secondary-foreground">
          <p>No account yet? Ask an administrator to create your staff access.</p>
          <p>Need help with access? Ask an administrator to reset your access.</p>
          <p>Need a loan? <Link href="/apply" className="font-bold text-primary-hover underline underline-offset-2">Submit an application</Link></p>
        </div>
      </section>
    </div>
    <div className="mt-auto px-5 pb-5 pt-4 text-center text-sm text-secondary-foreground lg:px-10 lg:pb-7"><Link href="/" className="inline-flex min-h-11 items-center justify-center px-4 font-semibold text-primary-hover lg:hidden">Back to website</Link><p className="pt-1">© {clientConfig.name}</p></div>
  </main>
}
