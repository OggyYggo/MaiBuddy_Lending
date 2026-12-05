import { AuthBrandPanel } from "@/components/auth/AuthBrandPanel"
import { LoginForm } from "@/components/auth/LoginForm"

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const error = Array.isArray(params.error) ? params.error[0] : params.error
  return <div className="min-h-dvh lg:flex">
    <AuthBrandPanel />
    <LoginForm initialReason={error ?? null} />
  </div>
}
