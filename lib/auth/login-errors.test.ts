import { noticeFromAuthError, noticeFromReason } from "./login-errors"

describe("login notice mapping", () => {
  it("maps inactive account reason", () => expect(noticeFromReason("account_not_active")).toEqual({ kind: "inactive" }))
  it("maps expired session reason", () => expect(noticeFromReason("session_expired")).toEqual({ kind: "expired" }))
  it("ignores an unrecognized reason", () => expect(noticeFromReason("other")).toBeNull())
  it("maps invalid credentials by status and code", () => expect(noticeFromAuthError({ status: 400, code: "invalid_credentials" })).toEqual({ kind: "invalid" }))
  it("maps invalid credentials by message", () => expect(noticeFromAuthError({ message: "Invalid login credentials" })).toEqual({ kind: "invalid" }))
  it("maps HTTP rate limiting", () => expect(noticeFromAuthError({ status: 429 })).toEqual({ kind: "locked" }))
  it("maps request rate limiting", () => expect(noticeFromAuthError({ code: "over_request_rate_limit" })).toEqual({ kind: "locked" }))
  it("maps email rate limiting", () => expect(noticeFromAuthError({ code: "over_email_send_rate_limit" })).toEqual({ kind: "locked" }))
  it("maps missing Supabase configuration", () => expect(noticeFromAuthError({ message: "Missing Supabase environment variables" })).toEqual({ kind: "config" }))
  it("maps network failures", () => expect(noticeFromAuthError({ message: "fetch failed: network unavailable" })).toEqual({ kind: "network" }))
  it("maps unrecognized authentication errors", () => expect(noticeFromAuthError({ status: 500, message: "unexpected failure" })).toEqual({ kind: "unknown" }))
})
