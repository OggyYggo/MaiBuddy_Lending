import type { Metadata } from "next"
import { createClient } from "@/utils/supabase/server"
import { redirect } from "next/navigation"
import { LandingPage } from "@/components/landing/landing-page"
import { clientConfig } from "@/lib/client-config"

export const metadata: Metadata = {
  title: `Personal Loans | ${clientConfig.name}`,
  description: `Estimate a personal loan payment and apply online. ${clientConfig.name} staff will review your application and contact you about next steps.`,
  openGraph: {
    title: `Personal Loans | ${clientConfig.name}`,
    description: `Estimate a personal loan payment and apply online with ${clientConfig.name}.`,
    type: "website",
  },
}

export default async function Home() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user) redirect("/dashboard")
  return <LandingPage />
}
