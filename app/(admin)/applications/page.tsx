'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/utils/supabase/client'
import { generateSchedule } from '@/lib/loan/engine'
import Decimal from 'decimal.js'
import type { Database } from '@/types/supabase'
import { Swal, showSweetAlert, showSweetToast } from '@/lib/sweet-alert'
import { useNewApplicationsCount } from '../NewApplicationsProvider'
import { clientConfig } from '@/lib/client-config'

type Borrower = Database['public']['Tables']['borrowers']['Row']
type Application = Database['public']['Tables']['applications']['Row']

const todayDateInput = () => {
  const today = new Date()
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
  return today.toISOString().slice(0, 10)
}

const dateInputToLocalDate = (value: string) => {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

function waitingTime(createdAt: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

export default function ApplicationsPage() {
  const [applications, setApplications] = useState<Application[]>([])
  const [borrowers, setBorrowers] = useState<Borrower[]>([])
  const [pendingLoanIds, setPendingLoanIds] = useState<Record<string, string>>({})
  const [showForm, setShowForm] = useState(false)
  const [editingApplicationId, setEditingApplicationId] = useState<string | null>(null)
  const [editingApprovedApplication, setEditingApprovedApplication] = useState(false)
  const [editingRecordOnly, setEditingRecordOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(10)
  const [totalCount, setTotalCount] = useState(0)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [newOnly, setNewOnly] = useState(false)
  const supabase = createClient()
  const router = useRouter()
  const newApplicationsCount = useNewApplicationsCount()

  const [formData, setFormData] = useState({
    borrower_id: '',
    borrower_name: '',
    amount: '',
    borrowed_date: todayDateInput(),
    term_months: '',
    purpose: '',
    repayment_style: 'EQUAL_PRINCIPAL' as 'EQUAL_PRINCIPAL' | 'EQUAL_PAYMENT' | 'LUMP_SUM',
    custom_rate: '',
    rate_override_reason: '',
  })
  const [borrowerSearch, setBorrowerSearch] = useState('')
  const [showBorrowerDropdown, setShowBorrowerDropdown] = useState(false)

  const [schedulePreview, setSchedulePreview] = useState<any[]>([])

  useEffect(() => {
    setNewOnly(new URLSearchParams(window.location.search).get('filter') === 'new')
    fetchBorrowers()
    fetchSettings()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { data: profile } = await supabase.from('profiles').select('role, status').eq('id', user.id).single()
      setIsSuperAdmin(profile?.role === 'super_admin' && profile.status === 'active')
    })
  }, [])

  useEffect(() => {
    fetchApplications()
    const refreshApplications = () => { void fetchApplications() }
    window.addEventListener('new-applications-changed', refreshApplications)
    return () => window.removeEventListener('new-applications-changed', refreshApplications)
  }, [currentPage, newOnly])

  const fetchApplications = async () => {
    setLoading(true)
    setFetchError(null)
    const from = (currentPage - 1) * itemsPerPage
    const to = from + itemsPerPage - 1

    let query = supabase
      .from('applications')
      .select('*, borrowers!applications_borrower_id_fkey(full_name)', { count: 'exact' })
      .is('archived_at', null)
    if (newOnly) query = query.eq('submission_source', 'online').is('first_viewed_at', null)
    const { data, error, count } = await query
      .order('first_viewed_at', { ascending: true, nullsFirst: true })
      .order('created_at', { ascending: false })
      .range(from, to)

    if (error) {
      const details = [
        error.message,
        error.details,
        error.hint,
        error.code ? `Code: ${error.code}` : null,
      ].filter(Boolean).join(' — ')
      console.error('Error fetching applications:', {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code,
      })
      setFetchError(details || 'Could not load applications. Check the Supabase request in the browser Network tab for the response details.')
    } else {
      setApplications(data || [])
      setTotalCount(count || 0)
      const { data: loans, error: loansError } = await supabase
        .from('loans')
        .select('id, application_id, status, disbursed_at')
        .eq('status', 'pending_disbursement')
        .is('disbursed_at', null)
      if (loansError) {
        console.error('Error fetching pending application loans:', loansError)
      } else {
        const loanIdsByApplication: Record<string, string> = {}
        for (const loan of loans || []) {
          if (loan.application_id) loanIdsByApplication[loan.application_id] = loan.id
        }
        setPendingLoanIds(loanIdsByApplication)
      }
    }
    setLoading(false)
  }

  const fetchBorrowers = async () => {
    const { data, error } = await supabase
      .from('borrowers')
      .select('*')
      .is('archived_at', null)
      .order('full_name', { ascending: true })

    if (error) {
      console.error('Error fetching borrowers:', error)
    } else {
      setBorrowers(data || [])
    }
  }

  const fetchSettings = async () => {
    const { data, error } = await supabase
      .from('settings')
      .select('*')

    if (error) {
      console.error('Error fetching settings:', error)
    } else {
      const settingsMap: Record<string, string> = {}
      data?.forEach((setting) => {
        settingsMap[setting.key] = setting.value
      })
      setSettings(settingsMap)
    }
  }

  const handleFormChange = (field: string, value: string) => {
    setFormData({ ...formData, [field]: value })

    if (field === 'amount' || field === 'term_months' || field === 'repayment_style' || field === 'custom_rate' || field === 'borrowed_date') {
      updateSchedulePreview({ ...formData, [field]: value })
    }
  }

  const updateSchedulePreview = (data: typeof formData) => {
    if (data.amount && data.term_months && data.repayment_style) {
      try {
        const rate = data.custom_rate ? parseFloat(data.custom_rate) : (settings.monthly_rate ? parseFloat(settings.monthly_rate) : clientConfig.defaultMonthlyRate)
        const schedule = generateSchedule({
          principal: new Decimal(data.amount),
          rate: new Decimal(rate),
          months: parseInt(data.term_months),
          style: data.repayment_style,
          startDate: dateInputToLocalDate(data.borrowed_date),
        })
        setSchedulePreview(schedule)
      } catch (err) {
        console.error('Error generating schedule:', err)
        setSchedulePreview([])
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    const requestedAmount = Number(formData.amount)
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      void showSweetAlert('error', 'Invalid loan amount', 'Enter a valid amount greater than zero.')
      return
    }

    if (formData.custom_rate) {
      const rate = parseFloat(formData.custom_rate)
      const minRate = settings.min_rate ? parseFloat(settings.min_rate) : 0.01
      const maxRate = settings.max_rate ? parseFloat(settings.max_rate) : 0.10

      if (rate < minRate || rate > maxRate) {
        void showSweetAlert('warning', 'Rate outside allowed range', `Custom rate must be between ${(minRate * 100).toFixed(2)}% and ${(maxRate * 100).toFixed(2)}%.`)
        return
      }

      if (!formData.rate_override_reason.trim()) {
        void showSweetAlert('warning', 'Reason required', 'Please provide a reason for the rate override.')
        return
      }
    }

    const applicationData = {
      borrower_id: formData.borrower_id,
      amount: requestedAmount,
      borrowed_date: formData.borrowed_date,
      term_months: parseInt(formData.term_months),
      purpose: formData.purpose || null,
      repayment_style: formData.repayment_style,
      custom_rate: formData.custom_rate ? parseFloat(formData.custom_rate) : null,
      rate_override_reason: formData.custom_rate ? formData.rate_override_reason : null,
    }
    if (!applicationData.borrower_id || !applicationData.term_months) {
      void showSweetAlert('warning', 'Application incomplete', 'Select a borrower and enter the loan term.')
      return
    }

    setSaving(true)
    if (editingApplicationId && editingRecordOnly) {
      const { data: updated, error } = await supabase
        .from('applications')
        .update(applicationData)
        .eq('id', editingApplicationId)
        .select('id')
        .single()
      if (error || !updated) {
        setSaving(false)
        void showSweetAlert('error', 'Application not updated', error?.message || 'The application record could not be updated.')
        return
      }

      const { data: { user } } = await supabase.auth.getUser()
      const original = applications.find((application) => application.id === editingApplicationId)
      const { error: auditError } = await supabase.from('audit_logs').insert({
        actor_id: user?.id || null,
        action: 'edit_application_record',
        entity: 'application',
        entity_id: editingApplicationId,
        before_data: original ? {
          borrower_id: original.borrower_id,
          amount: original.amount,
          borrowed_date: original.borrowed_date,
          term_months: original.term_months,
          purpose: original.purpose,
          repayment_style: original.repayment_style,
        } : null,
        after_data: {
          borrower_id: applicationData.borrower_id,
          amount: applicationData.amount,
          borrowed_date: applicationData.borrowed_date,
          term_months: applicationData.term_months,
          purpose: applicationData.purpose,
          repayment_style: applicationData.repayment_style,
          record_only: true,
        },
      })
      setSaving(false)
      if (auditError) {
        console.error('Application updated but audit log could not be written:', auditError.message)
        void showSweetAlert('warning', 'Application updated', 'The application record was updated, but its audit entry could not be saved. Any issued loan and payment history remain unchanged.')
      } else {
        void showSweetAlert('success', 'Application updated', 'The application record was updated. Any issued loan and payment history remain unchanged.')
      }
      setShowForm(false)
      setEditingApplicationId(null)
      setEditingRecordOnly(false)
      setCurrentPage(1)
      await fetchApplications()
      return
    }

    if (editingApplicationId && editingApprovedApplication) {
      const { data: loanId, error } = await supabase.rpc('update_pending_application_and_loan', {
        p_application_id: editingApplicationId,
        p_borrower_id: applicationData.borrower_id,
        p_amount: applicationData.amount,
        p_borrowed_date: applicationData.borrowed_date,
        p_term_months: applicationData.term_months,
        p_purpose: applicationData.purpose,
        p_repayment_style: applicationData.repayment_style,
        p_monthly_rate: applicationData.custom_rate ?? (settings.monthly_rate ? parseFloat(settings.monthly_rate) : clientConfig.defaultMonthlyRate),
        p_custom_rate: applicationData.custom_rate,
        p_rate_override_reason: applicationData.rate_override_reason,
      })
      setSaving(false)
      if (error || !loanId) {
        const errorMessage = error?.code === 'PGRST202'
          ? 'The application edit database function is not installed yet. Apply the Supabase migrations 20261030120000_application_approval_and_lump_sum.sql and 20261030130000_edit_approved_pending_applications.sql, then try again.'
          : error?.message || 'The linked loan could not be updated.'
        void showSweetAlert('error', 'Application not updated', errorMessage)
        return
      }
      await showSweetAlert('success', 'Application updated', 'The application and pending loan schedule have been updated.')
      router.push(`/loans/${loanId}`)
      router.refresh()
      return
    }

    let applicationId = editingApplicationId
    if (applicationId) {
      const { error } = await supabase.from('applications').update(applicationData).eq('id', applicationId)
      if (error) {
        setSaving(false)
        void showSweetAlert('error', 'Application not saved', `Could not update this application: ${error.message}`)
        return
      }
    } else {
      const { data, error } = await supabase.from('applications').insert({ ...applicationData, status: 'draft' }).select('id').single()
      if (error || !data) {
        setSaving(false)
        void showSweetAlert('error', 'Application not saved', `Could not create this application: ${error?.message || 'No application ID returned.'}`)
        return
      }
      applicationId = data.id
    }

    const { data: loanId, error: approvalError } = await supabase.rpc('approve_application_and_create_loan', {
      p_application_id: applicationId,
      p_monthly_rate: applicationData.custom_rate ?? (settings.monthly_rate ? parseFloat(settings.monthly_rate) : clientConfig.defaultMonthlyRate),
    })
    setSaving(false)
    if (approvalError || !loanId) {
      console.error('Error approving application:', approvalError?.code, approvalError?.message, approvalError?.details)
      const errorMessage = approvalError?.code === 'PGRST202'
        ? 'The approval database function is not installed yet. Apply the Supabase migrations 20261030120000_application_approval_and_lump_sum.sql and 20261030130000_edit_approved_pending_applications.sql, then edit this saved draft and save it again.'
        : approvalError?.message || 'No loan was created. This application remains saved as a draft and can be retried.'
      void showSweetAlert('error', 'Application saved, approval failed', errorMessage)
      setCurrentPage(1)
      await fetchApplications()
      return
    }

    await showSweetAlert('success', 'Application approved', 'The loan is ready for disbursement.')
    setCurrentPage(1)
    router.push(`/loans/${loanId}`)
    router.refresh()
  }

  const handleEdit = (application: Application) => {
    const hasPendingLoan = Boolean(pendingLoanIds[application.id])
    setEditingApprovedApplication(application.status === 'approved' && hasPendingLoan)
    setEditingRecordOnly(application.status !== 'draft' && application.status !== 'in_review' && !hasPendingLoan)
    const borrower = borrowers.find((b) => b.id === application.borrower_id)
    setEditingApplicationId(application.id)
    setFormData({
      borrower_id: application.borrower_id,
      borrower_name: borrower?.full_name || '',
      amount: application.amount.toString(),
      borrowed_date: (application as any).borrowed_date || todayDateInput(),
      term_months: application.term_months.toString(),
      purpose: application.purpose || '',
      repayment_style: application.repayment_style,
      custom_rate: (application as any).custom_rate?.toString() || '',
      rate_override_reason: (application as any).rate_override_reason || '',
    })
    setBorrowerSearch(borrower ? `${borrower.full_name} - ${borrower.phone}` : '')
    updateSchedulePreview({
      borrower_id: application.borrower_id,
      borrower_name: borrower?.full_name || '',
      amount: application.amount.toString(),
      borrowed_date: (application as any).borrowed_date || todayDateInput(),
      term_months: application.term_months.toString(),
      purpose: application.purpose || '',
      repayment_style: application.repayment_style,
      custom_rate: (application as any).custom_rate?.toString() || '',
      rate_override_reason: (application as any).rate_override_reason || '',
    })
    setShowForm(true)
  }

  const handleArchive = async (application: Application) => {
    const confirmation = await Swal.fire({
      icon: 'warning',
      title: 'Archive application?',
      text: `This ${application.status.replace('_', ' ')} application will be hidden from regular work lists. A super admin can restore it from Archive History.`,
      showCancelButton: true,
      confirmButtonText: 'Archive application',
      cancelButtonText: 'Keep application',
      confirmButtonColor: '#4f46e5',
    })
    if (!confirmation.isConfirmed) return

    const { error } = await supabase.rpc('archive_application_record', { p_application_id: application.id })
    if (error) {
      console.error('Error archiving application:', error)
      void showSweetAlert('error', 'Could not archive application', error.message)
      return
    }
    void showSweetToast('success', 'Application archived')
    setCurrentPage(1)
    fetchApplications()
  }

  const statusColors: Record<string, string> = {
    draft: 'bg-gray-100 text-gray-800',
    in_review: 'bg-yellow-100 text-yellow-800',
    approved: 'bg-green-100 text-green-800',
    declined: 'bg-red-100 text-red-800',
    withdrawn: 'bg-gray-100 text-gray-800',
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-800 md:text-2xl">Applications</h1>
          <p className="mt-1 text-sm text-slate-500">Create and edit applications, then approve them straight to disbursement. Approved applications remain editable while their loan is pending disbursement.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            const nextNewOnly = !newOnly
            setNewOnly(nextNewOnly)
            setCurrentPage(1)
            const url = new URL(window.location.href)
            if (nextNewOnly) url.searchParams.set('filter', 'new')
            else url.searchParams.delete('filter')
            window.history.replaceState({}, '', url)
          }}
          className={`rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${newOnly ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
        >
          {newOnly ? 'Showing new' : 'New'}{newApplicationsCount > 0 ? ` (${newApplicationsCount})` : ''}
        </button>
        <button
          onClick={() => {
            setEditingApplicationId(null)
            setEditingApprovedApplication(false)
          setEditingRecordOnly(false)
            setEditingRecordOnly(false)
            setFormData({ borrower_id: '', borrower_name: '', amount: '', borrowed_date: todayDateInput(), term_months: '', purpose: '', repayment_style: 'EQUAL_PRINCIPAL', custom_rate: '', rate_override_reason: '' })
            setBorrowerSearch('')
            setSchedulePreview([])
            setShowForm(true)
          }}
          className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-200 transition hover:bg-indigo-700 md:text-base"
        >
          New Application
        </button>
        </div>
      </div>

      {showForm && (
        <div className="bg-white p-4 md:p-6 rounded-lg shadow border border-gray-200 mb-6">
          <h2 className="text-base md:text-lg font-semibold mb-4">{editingApplicationId ? 'Edit Loan Application' : 'New Loan Application'}</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            {editingRecordOnly && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                This edits the application record only. Any issued loan, repayment schedule, and payment history will remain unchanged.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="relative sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Borrower *
                </label>
                <input
                  type="text"
                  required
                  value={borrowerSearch}
                  onChange={(e) => {
                    setBorrowerSearch(e.target.value)
                    setShowBorrowerDropdown(true)
                  }}
                  onFocus={() => setShowBorrowerDropdown(true)}
                  onBlur={() => setTimeout(() => setShowBorrowerDropdown(false), 200)}
                  placeholder="Search borrower by name or phone..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {showBorrowerDropdown && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg max-h-60 overflow-auto">
                    {borrowers
                      .filter((b) =>
                        b.full_name.toLowerCase().includes(borrowerSearch.toLowerCase()) ||
                        b.phone.includes(borrowerSearch)
                      )
                      .map((b) => (
                        <div
                          key={b.id}
                          onClick={() => {
                            setBorrowerSearch(`${b.full_name} - ${b.phone}`)
                            handleFormChange('borrower_id', b.id)
                            setShowBorrowerDropdown(false)
                          }}
                          className="px-3 py-2 hover:bg-gray-100 cursor-pointer"
                        >
                          {b.full_name} - {b.phone}
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Amount (₱) *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={formData.amount ? `₱${Number(formData.amount).toLocaleString('en-PH', { maximumFractionDigits: 2 })}` : ''}
                  onChange={(e) => handleFormChange('amount', e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1'))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Borrowed Date *</label>
                <input type="date" required value={formData.borrowed_date} onChange={(e) => handleFormChange('borrowed_date', e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Term (months) *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  max="36"
                  value={formData.term_months}
                  onChange={(e) => handleFormChange('term_months', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Repayment Style *
                </label>
                <select
                  required
                  value={formData.repayment_style}
                  onChange={(e) => handleFormChange('repayment_style', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="EQUAL_PRINCIPAL">Installment</option>
                  <option value="LUMP_SUM">Lump Sum</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Custom Monthly Rate (optional)
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  max="1"
                  placeholder={`Default: ${settings.monthly_rate ? (parseFloat(settings.monthly_rate) * 100).toFixed(2) : (clientConfig.defaultMonthlyRate * 100).toFixed(2)}%`}
                  value={formData.custom_rate}
                  onChange={(e) => handleFormChange('custom_rate', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Leave empty to use default rate. Range: {settings.min_rate ? (parseFloat(settings.min_rate) * 100).toFixed(2) : '1.00'}% - {settings.max_rate ? (parseFloat(settings.max_rate) * 100).toFixed(2) : '10.00'}%
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Purpose
                </label>
                <input
                  type="text"
                  value={formData.purpose}
                  onChange={(e) => handleFormChange('purpose', e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {formData.custom_rate && (
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Rate Override Reason *
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={formData.rate_override_reason}
                    onChange={(e) => handleFormChange('rate_override_reason', e.target.value)}
                    placeholder="Explain why this rate is being overridden..."
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              )}
            </div>

            {schedulePreview.length > 0 && (
              <div className="mt-4 border-t pt-4">
                <h3 className="text-sm font-medium text-gray-700 mb-2">Schedule Preview</h3>
                <div className="overflow-x-auto -mx-4 md:mx-0 px-4 md:px-0">
                  <table className="w-full min-w-[760px] divide-y divide-slate-100">
                    <thead className="bg-slate-50/80">
                      <tr>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                          #
                        </th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                          Due Date
                        </th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase hidden sm:table-cell">
                          Principal
                        </th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                          Interest
                        </th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {schedulePreview.map((item, idx) => (
                        <tr key={idx}>
                          <td className="px-4 py-2 text-sm">{item.installmentNo}</td>
                          <td className="px-4 py-2 text-sm">
                            {new Date(item.dueDate).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-2 text-sm hidden sm:table-cell">
                            ₱{item.principalDue.toLocaleString()}
                          </td>
                          <td className="px-4 py-2 text-sm">
                            ₱{item.interestDue.toLocaleString()}
                          </td>
                          <td className="px-4 py-2 text-sm font-medium">
                            ₱{item.totalDue.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-2 text-sm text-gray-600">
                  Total Interest: ₱
                  {schedulePreview
                    .reduce((sum, item) => sum.add(item.interestDue), new Decimal(0))
                    .toLocaleString()}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-3">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700"
              >
                {saving ? 'Saving…' : editingApplicationId && (editingApprovedApplication || editingRecordOnly) ? 'Save Changes' : 'Save & Approve'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false)
                  setEditingApplicationId(null)
                  setEditingApprovedApplication(false)
                  setEditingRecordOnly(false)
                  setSchedulePreview([])
                }}
                className="px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <div className="text-center py-8">Loading...</div>
      ) : (
        <>
        {fetchError && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <p>Could not load applications: {fetchError}</p>
            <button type="button" onClick={fetchApplications} className="mt-2 font-semibold underline">Retry</button>
          </div>
        )}

        <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <div className="overflow-x-auto -mx-4 md:mx-0 px-4 md:px-0">
            <table className="w-full min-w-[1020px] divide-y divide-slate-100">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Borrower
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden sm:table-cell">
                    Source
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Amount
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Borrowed Date
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Waiting
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden sm:table-cell">
                    Term
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden md:table-cell">
                    Style
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {applications.map((app) => {
                  const isNew = app.submission_source === 'online' && !app.first_viewed_at
                  const attentionHours = Math.max(1, Number(settings.application_attention_limit_hours) || 24)
                  const needsAttention = app.status === 'in_review'
                    && Date.now() - new Date(app.created_at).getTime() > attentionHours * 60 * 60 * 1000
                  return (
                  <tr key={app.id} className={`transition-colors hover:bg-slate-50/70 ${isNew ? 'bg-rose-50/30' : ''}`}>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className={`text-sm text-gray-900 ${isNew ? 'font-bold' : 'font-medium'}`}>
                        {(app as any).borrowers?.full_name || 'Unknown'}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {isNew && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">New</span>}
                        {needsAttention && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Needs attention</span>}
                      </div>
                    </td>
                    <td className="hidden px-4 py-4 whitespace-nowrap sm:table-cell md:px-6">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-1 text-xs font-medium ${app.submission_source === 'online' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-700'}`}>
                          {app.submission_source === 'online' ? 'Online' : 'Admin'}
                        </span>
                        {app.possible_duplicate && (
                          <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800" title="Check for an existing borrower with matching details">
                            Possible duplicate
                          </span>
                        )}
                      </div>
                      {app.submission_source === 'online' && (
                        <span className="mt-1 block text-[11px] text-slate-500">
                          Ref: MB-{app.id.replaceAll('-', '').slice(0, 8).toUpperCase()}
                        </span>
                      )}
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-gray-900">
                        ₱{app.amount.toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                      {new Date(`${app.borrowed_date}T12:00:00`).toLocaleDateString()}
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-sm text-gray-700">
                      {app.status === 'in_review' ? `Submitted ${waitingTime(app.created_at)} ago` : '—'}
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap hidden sm:table-cell">
                      <div className="text-sm text-gray-900">{app.term_months} months</div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap hidden md:table-cell">
                      <div className="text-sm text-gray-900">
                        {app.repayment_style === 'LUMP_SUM' ? 'Lump Sum' : 'Installment'}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-1 text-xs rounded-full ${statusColors[app.status]}`}
                      >
                        {app.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <a
                        href={`/applications/${app.id}`}
                        className="text-indigo-600 hover:text-indigo-900"
                      >
                        Review
                      </a>
                      <button
                        type="button"
                        onClick={() => handleEdit(app)}
                        className="ml-2 md:ml-3 text-indigo-600 hover:text-indigo-900"
                      >
                        Edit
                      </button>
                      {isSuperAdmin && (app.status === 'draft' || app.status === 'in_review') && (
                        <button
                          type="button"
                          onClick={() => handleArchive(app)}
                          className="ml-2 md:ml-3 text-indigo-600 hover:text-indigo-800"
                        >
                          Archive
                        </button>
                      )}
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {applications.length === 0 && (
            <div className="text-center py-8 text-gray-500">No applications found</div>
          )}
        </div>

        {totalCount > itemsPerPage && (
          <div className="flex items-center justify-between px-4 py-3 bg-white border-t border-slate-100 sm:px-6">
            <div className="flex items-center text-sm text-gray-700">
              <span>
                Showing {Math.min((currentPage - 1) * itemsPerPage + 1, totalCount)} to {Math.min(currentPage * itemsPerPage, totalCount)} of {totalCount} results
              </span>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <span className="px-3 py-1.5 text-sm font-medium text-gray-700">
                Page {currentPage} of {Math.ceil(totalCount / itemsPerPage)}
              </span>
              <button
                onClick={() => setCurrentPage(prev => Math.min(prev + 1, Math.ceil(totalCount / itemsPerPage)))}
                disabled={currentPage >= Math.ceil(totalCount / itemsPerPage)}
                className="px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
        )}
        </>
      )}
    </div>
  )
}
