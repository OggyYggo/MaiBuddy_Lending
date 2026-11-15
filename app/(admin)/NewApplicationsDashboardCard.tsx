'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Clock3, TriangleAlert } from 'lucide-react'
import { createClient } from '@/utils/supabase/client'

function timeWaiting(createdAt: string | null) {
  if (!createdAt) return '—'
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000))
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'}`
}

export default function NewApplicationsDashboardCard() {
  const supabase = useMemo(() => createClient(), [])
  const [summary, setSummary] = useState({ count: 0, oldest: null as string | null, needsAttention: 0 })

  const refresh = useCallback(async () => {
    const [{ data: applications, error }, { data: settings }] = await Promise.all([
      supabase
        .from('applications')
        .select('created_at, status')
        .eq('submission_source', 'online')
        .is('first_viewed_at', null)
        .is('archived_at', null)
        .order('created_at', { ascending: true }),
      supabase.from('settings').select('value').eq('key', 'application_attention_limit_hours').maybeSingle(),
    ])
    if (error) return

    const rows = applications || []
    const hours = Math.max(1, Number(settings?.value) || 24)
    const cutoff = Date.now() - hours * 60 * 60 * 1000
    setSummary({
      count: rows.length,
      oldest: rows[0]?.created_at || null,
      needsAttention: rows.filter((application) =>
        application.status === 'in_review' && new Date(application.created_at).getTime() < cutoff,
      ).length,
    })
  }, [supabase])

  useEffect(() => {
    void refresh()
    const onRefresh = () => { void refresh() }
    window.addEventListener('focus', onRefresh)
    window.addEventListener('new-applications-changed', onRefresh)
    const interval = window.setInterval(onRefresh, 60_000)
    return () => {
      window.removeEventListener('focus', onRefresh)
      window.removeEventListener('new-applications-changed', onRefresh)
      window.clearInterval(interval)
    }
  }, [refresh])

  return (
    <Link
      href="/applications?filter=new"
      className="mb-6 flex flex-col gap-4 rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
          <span className="text-lg font-bold" aria-hidden="true">{summary.count > 9 ? '9+' : summary.count}</span>
          <span className="sr-only">{summary.count} new applications</span>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-800">New applications: {summary.count}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
            <Clock3 className="h-3.5 w-3.5" />
            Oldest waiting {timeWaiting(summary.oldest)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 text-sm font-medium text-indigo-700">
        {summary.needsAttention > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-800">
            <TriangleAlert className="h-3.5 w-3.5" />
            {summary.needsAttention} need attention
          </span>
        )}
        <span>Review new applications →</span>
      </div>
    </Link>
  )
}
