export type LoginNotice =
  | { kind: "invalid" }
  | { kind: "locked" }
  | { kind: "inactive" }
  | { kind: "expired" }
  | { kind: "config" }
  | { kind: "network" }
  | { kind: "unknown" }

export function noticeFromReason(reason: string | null): LoginNotice | null {
  if (reason === "account_not_active") return { kind: "inactive" }
  if (reason === "session_expired") return { kind: "expired" }
  return null
}

export function noticeFromAuthError(error: { status?: number; code?: string; message?: string }): LoginNotice {
  if (error.status === 429 || error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit") {
    return { kind: "locked" }
  }
  if (error.status === 400 && error.code === "invalid_credentials") return { kind: "invalid" }
  if (error.message?.toLowerCase().includes("invalid login credentials")) return { kind: "invalid" }
  if (error.message === "Missing Supabase environment variables") return { kind: "config" }
  if (error.message && /fetch|network/i.test(error.message)) return { kind: "network" }
  return { kind: "unknown" }
}

export function noticeCopy(notice: LoginNotice): string {
  switch (notice.kind) {
    case "invalid": return "Email or password is incorrect. Check them and try again."
    case "locked": return "Too many attempts. Wait a few minutes and try again, or ask an administrator to reset your access."
    case "inactive": return "This account is inactive. Ask an administrator to reactivate it before signing in again."
    case "expired": return "You were signed out after 15 minutes of inactivity. Please sign in again."
    case "config": return "Login is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY) for this environment, then redeploy."
    case "network": return "Could not reach the server. Check your connection and try again."
    case "unknown": return "Something went wrong while signing in. Please try again."
  }
}
