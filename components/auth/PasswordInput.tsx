"use client"

import { LockKeyhole, Eye, EyeOff } from "lucide-react"
import { useState } from "react"
import type { RefObject } from "react"

export function PasswordInput({ id, value, onChange, invalid, describedBy, inputRef }: {
  id: string; value: string; onChange: (value: string) => void; invalid: boolean; describedBy?: string; inputRef: RefObject<HTMLInputElement | null>
}) {
  const [visible, setVisible] = useState(false)
  return <div className="relative mt-2">
    <LockKeyhole aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-secondary-foreground" />
    <input ref={inputRef} id={id} name="password" type={visible ? "text" : "password"} autoComplete="current-password" value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={invalid} aria-describedby={describedBy} aria-required="true" className={`h-[54px] w-full rounded-xl border-[1.5px] bg-white pl-11 pr-[88px] text-base text-foreground outline-none focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-ring focus-visible:outline-offset-2 ${invalid ? "border-danger" : "border-input-strong"}`} />
    <button type="button" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={() => setVisible((current) => !current)} className="absolute right-1.5 top-1/2 inline-flex h-11 min-w-[58px] -translate-y-1/2 items-center justify-center gap-1 rounded-lg px-2 text-sm font-bold text-primary-hover hover:bg-primary-soft">
      {visible ? <EyeOff aria-hidden="true" size={16} /> : <Eye aria-hidden="true" size={16} />}{visible ? "Hide" : "Show"}
    </button>
  </div>
}
