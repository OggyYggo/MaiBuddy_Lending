import { ApplicationWizard } from "@/components/apply/wizard"

export default async function ApplyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams
  const single = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value
  return <ApplicationWizard query={{ amount: single(params.amount), term: single(params.term ?? params.term_months), style: single(params.style ?? params.repayment_style) }} />
}
