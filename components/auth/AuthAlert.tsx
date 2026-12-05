import { CircleAlert, Info, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"

export function AuthAlert({ kind, children }: { kind: "error" | "warning" | "info"; children: ReactNode }) {
  const styles = {
    error: { role: "alert" as const, Icon: CircleAlert, className: "border-danger-border bg-danger-bg text-danger-ink", icon: "text-danger" },
    warning: { role: "alert" as const, Icon: TriangleAlert, className: "border-warning-border bg-warning-bg text-warning-ink", icon: "text-warning" },
    info: { role: "status" as const, Icon: Info, className: "border-primary-light bg-primary-soft text-primary-ink", icon: "text-primary" },
  }[kind]
  const { Icon } = styles
  return <div role={styles.role} className={`flex items-start gap-3 rounded-xl border px-4 py-3.5 text-sm leading-5 ${styles.className}`}>
    <Icon aria-hidden="true" className={`mt-0.5 h-5 w-5 shrink-0 ${styles.icon}`} />
    <div>{children}</div>
  </div>
}
