'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { showSweetToast } from '@/lib/sweet-alert'
import { clientConfig } from '@/lib/client-config'

const NewApplicationsCountContext = createContext(0)
const BASE_TITLE = clientConfig.name

export function useNewApplicationsCount() {
  return useContext(NewApplicationsCountContext)
}

export default function NewApplicationsProvider({
  initialCount,
  children,
}: {
  initialCount: number
  children: React.ReactNode
}) {
  const [count, setCount] = useState(initialCount)
  const router = useRouter()
  const pathname = usePathname()
  const section = pathname.split('/')[1]
  const pageTitle = section === 'archive'
    ? 'Archive History'
    : section?.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
  const title = clientConfig.id === 'ben' && pageTitle ? `${pageTitle} | ${BASE_TITLE}` : BASE_TITLE
  const supabase = useMemo(() => createClient(), [])

  const refreshCount = useCallback(async () => {
    const { data, error } = await supabase.rpc('new_application_count')
    if (!error && typeof data === 'number') setCount(data)
  }, [supabase])

  useEffect(() => {
    document.title = count > 0 ? `(${count}) ${title}` : title
  }, [count, title])

  useEffect(() => {
    const channel = supabase
      .channel('admin-new-applications')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'applications',
        filter: 'submission_source=eq.online',
      }, async (payload) => {
        const application = payload.new as {
          id: string
          borrower_id: string
          amount: number
          term_months: number
          first_viewed_at: string | null
        }
        if (application.first_viewed_at === null) {
          const { data: borrower } = await supabase
            .from('borrowers')
            .select('full_name')
            .eq('id', application.borrower_id)
            .maybeSingle()
          const firstName = borrower?.full_name?.trim().split(/\s+/)[0] || 'A new applicant'
          const amount = Number(application.amount).toLocaleString('en-PH', {
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
          })
          void showSweetToast(
            'info',
            `New application from ${firstName}, ₱${amount}, ${application.term_months} months`,
          )
        }
        await refreshCount()
        window.dispatchEvent(new Event('new-applications-changed'))
        router.refresh()
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'applications',
      }, async () => {
        await refreshCount()
        window.dispatchEvent(new Event('new-applications-changed'))
      })
      .subscribe()

    const refreshOnFocus = () => { void refreshCount() }
    window.addEventListener('focus', refreshOnFocus)
    const interval = window.setInterval(refreshOnFocus, 60_000)

    return () => {
      window.removeEventListener('focus', refreshOnFocus)
      window.clearInterval(interval)
      void supabase.removeChannel(channel)
      document.title = BASE_TITLE
    }
  }, [refreshCount, router, supabase])

  return (
    <NewApplicationsCountContext.Provider value={count}>
      {children}
    </NewApplicationsCountContext.Provider>
  )
}
