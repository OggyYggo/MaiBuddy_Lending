'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/utils/supabase/client'
import type { Database } from '@/types/supabase'
import { Swal, showSweetAlert, showSweetToast } from '@/lib/sweet-alert'

type Payment = Database['public']['Tables']['payments']['Row'] & {
  loans: Database['public']['Tables']['loans']['Row'] & {
    borrowers: Database['public']['Tables']['borrowers']['Row']
  }
}
type ScheduleItem = Database['public']['Tables']['schedule_items']['Row']
type PaymentType = 'principal' | 'interest' | 'penalty' | 'installment'

function remainingScheduleAmounts(item: ScheduleItem) {
  const principal = Math.max(Number(item.principal_due) - Number(item.principal_paid), 0)
  const interest = Math.max(Number(item.interest_due) - Number(item.interest_paid), 0)

  return { principal, interest, total: principal + interest }
}

function formatCurrency(amount: number) {
  return `₱${amount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function formatPaymentType(paymentType: string | null | undefined) {
  if (paymentType === 'installment') return 'Installment (principal + interest)'
  if (paymentType === 'principal') return 'Principal only'
  if (paymentType === 'interest') return 'Interest only'
  if (paymentType === 'penalty') return 'Penalty'
  return 'Principal only'
}

export default function PaymentsPage() {
  const [payments, setPayments] = useState<Payment[]>([])
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [showForm, setShowForm] = useState(false)
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [actingOnPaymentId, setActingOnPaymentId] = useState<string | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(10)
  const [totalCount, setTotalCount] = useState(0)
  const supabase = createClient()

  const [formData, setFormData] = useState({
    loan_id: '',
    amount: '',
    payment_type: 'installment' as PaymentType,
    method: 'cash' as 'cash' | 'bank' | 'e_wallet' | 'check',
    reference: '',
    received_at: new Date().toISOString().split('T')[0],
    allocation_override_reason: '',
  })

  const [loans, setLoans] = useState<any[]>([])
  const [scheduleState, setScheduleState] = useState<{
    loanId: string
    items: ScheduleItem[]
    error: string | null
  }>({ loanId: '', items: [], error: null })
  const [showFullSchedule, setShowFullSchedule] = useState(false)
  const selectedLoan = loans.find((loan) => loan.id === formData.loan_id)
  const loanSchedule = scheduleState.loanId === formData.loan_id ? scheduleState.items : []
  const scheduleLoading = Boolean(
    showForm && formData.loan_id && scheduleState.loanId !== formData.loan_id,
  )
  const scheduleError = scheduleState.loanId === formData.loan_id ? scheduleState.error : null
  const nextScheduleItem = loanSchedule
    .filter((item) => item.status !== 'paid' && remainingScheduleAmounts(item).total > 0)
    .sort((left, right) => left.due_date.localeCompare(right.due_date) || left.installment_no - right.installment_no)[0]
  const nextScheduleAmounts = nextScheduleItem ? remainingScheduleAmounts(nextScheduleItem) : null
  const enteredAmount = Number(formData.amount)
  const accruedScheduleInterest = loanSchedule
    .filter((item) => item.due_date <= formData.received_at)
    .reduce((sum, item) => sum + Math.max(Number(item.interest_due) - Number(item.interest_paid), 0), 0)
  const nextInstallmentInterest = loanSchedule
    .filter((item) => item.due_date > formData.received_at && Number(item.interest_paid) < Number(item.interest_due))
    .sort((left, right) => left.due_date.localeCompare(right.due_date) || left.installment_no - right.installment_no)[0]
  const automaticInterestDue = accruedScheduleInterest + (nextInstallmentInterest
    ? Math.max(Number(nextInstallmentInterest.interest_due) - Number(nextInstallmentInterest.interest_paid), 0)
    : 0)
  const estimatedInstallmentInterest = formData.payment_type === 'installment'
    ? Math.min(enteredAmount, automaticInterestDue)
    : 0
  const estimatedInstallmentPrincipal = formData.payment_type === 'installment' && nextScheduleAmounts
    ? Math.min(Math.max(enteredAmount - estimatedInstallmentInterest, 0), Number(selectedLoan?.outstandingBalance || 0))
    : 0
  const projectedPrincipalReduction = formData.payment_type === 'principal'
    ? enteredAmount
    : estimatedInstallmentPrincipal
  const projectedBalance = selectedLoan?.outstandingBalance != null
    && Number.isFinite(enteredAmount)
    && enteredAmount > 0
    ? Math.max(
        0,
        selectedLoan.outstandingBalance - projectedPrincipalReduction,
      )
    : null

  useEffect(() => {
    setCurrentPage(1)
    fetchPayments()
    fetchLoans()
  }, [statusFilter])

  useEffect(() => {
    fetchPayments()
  }, [currentPage])

  useEffect(() => {
    let cancelled = false

    if (!showForm || !formData.loan_id) return

    const loanId = formData.loan_id

    const fetchLoanSchedule = async () => {
      const scheduleClient = createClient()
      const { data: version, error: versionError } = await scheduleClient
        .from('schedule_versions')
        .select('id')
        .eq('loan_id', loanId)
        .eq('is_current', true)
        .maybeSingle()

      if (cancelled) return
      if (versionError || !version) {
        if (versionError) console.error('Error loading current schedule version:', versionError)
        setScheduleState({ loanId, items: [], error: 'Could not load this loan schedule.' })
        return
      }
      const { data, error } = await scheduleClient
        .from('schedule_items')
        .select('*')
        .eq('version_id', version.id)
        .order('installment_no', { ascending: true })

      if (cancelled) return

      if (error) {
        console.error('Error fetching selected loan schedule:', error)
        setScheduleState({ loanId, items: [], error: 'Could not load this loan schedule.' })
      } else {
        setScheduleState({ loanId, items: data || [], error: null })
      }
    }

    void fetchLoanSchedule()

    return () => {
      cancelled = true
    }
  }, [formData.loan_id, showForm])

  const fetchPayments = async () => {
    setLoading(true)
    const from = (currentPage - 1) * itemsPerPage
    const to = from + itemsPerPage - 1

    let query = supabase
      .from('payments')
      .select('*, loans(borrowers(full_name))', { count: 'exact' })
      .order('received_at', { ascending: false })
      .range(from, to)

    if (statusFilter !== 'all') {
      query = query.eq('status', statusFilter)
    }

    const { data, error, count } = await query

    if (error) {
      console.error('Error fetching payments:', error)
    } else {
      setPayments(data || [])
      setTotalCount(count || 0)
    }
    setLoading(false)
  }

  const fetchLoans = async () => {
    const { data, error } = await supabase
      .from('loans')
      .select('id, principal, borrowers(full_name)')
      .eq('status', 'active')
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Error fetching loans:', error)
    } else {
      const activeLoans = data || []
      const loanIds = activeLoans.map((loan) => loan.id)
      let balanceQueryFailed = false
      const principalBalances = new Map<string, number>()

      if (loanIds.length > 0) {
        const { data: balances, error: balanceError } = await supabase
          .from('loan_principal_balances')
          .select('loan_id, principal_outstanding')
          .in('loan_id', loanIds)

        if (balanceError) {
          console.error('Error fetching outstanding loan balances:', balanceError)
          balanceQueryFailed = true
        } else {
          for (const balance of balances || []) {
            principalBalances.set(balance.loan_id, Number(balance.principal_outstanding))
          }
        }
      }

      setLoans(activeLoans.map((loan) => ({
        ...loan,
        outstandingBalance: balanceQueryFailed
          ? null
          : principalBalances.get(loan.id) ?? Number(loan.principal),
      })))
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const amount = Number(formData.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      void showSweetAlert('error', 'Invalid payment amount', 'Enter a valid payment amount greater than zero.')
      return
    }
    if (formData.payment_type !== 'installment' && !formData.allocation_override_reason.trim()) {
      void showSweetAlert('error', 'Reason required', 'Enter a reason when choosing a manual payment allocation.')
      return
    }
    if (formData.payment_type === 'installment') {
      if (scheduleLoading || scheduleError) {
        void showSweetAlert('error', 'Schedule unavailable', 'Load the selected loan schedule before recording an installment payment.')
        return
      }
      const installment = nextScheduleItem
      if (!installment) {
        void showSweetAlert('error', 'No unpaid installment', 'This loan has no remaining scheduled installment to apply this payment to.')
        return
      }
    }

    const receivedAt = new Date(formData.received_at).toISOString()
    const { data: { user } } = await supabase.auth.getUser()

    if (editingPaymentId) {
      const payment = payments.find((item) => item.id === editingPaymentId)
      if (!payment || payment.status !== 'pending') {
        void showSweetAlert('error', 'Payment cannot be edited', 'Only pending payments can be changed.')
        setShowForm(false)
        setEditingPaymentId(null)
        return
      }

      const updatedPayment = {
        loan_id: formData.loan_id,
        amount,
        payment_type: formData.payment_type,
        method: formData.method,
        reference: formData.reference || null,
        received_at: receivedAt,
        allocation_override_reason: formData.allocation_override_reason.trim() || null,
      }
      const { data, error } = await supabase
        .from('payments')
        .update(updatedPayment)
        .eq('id', editingPaymentId)
        .eq('status', 'pending')
        .select('id')
        .maybeSingle()

      if (error) {
        console.error('Error updating pending payment:', error)
        void showSweetAlert('error', 'Payment not updated', error.message)
        return
      }
      if (!data) {
        void showSweetAlert('error', 'Payment cannot be edited', 'It may have been posted or voided by another admin. Refresh and try again.')
        setShowForm(false)
        setEditingPaymentId(null)
        setCurrentPage(1)
        await fetchPayments()
        return
      }

      const { error: auditError } = await supabase.from('audit_logs').insert({
        actor_id: user?.id ?? null,
        action: 'edit_pending_payment',
        entity: 'payment',
        entity_id: payment.id,
        before_data: {
          loan_id: payment.loan_id,
          amount: payment.amount,
          payment_type: payment.payment_type,
          method: payment.method,
          reference: payment.reference,
          received_at: payment.received_at,
        },
        after_data: updatedPayment,
      })

      setShowForm(false)
      setEditingPaymentId(null)
      setCurrentPage(1)
      await fetchPayments()
      if (auditError) {
        console.error('Payment updated, but its audit entry could not be saved:', auditError)
        void showSweetAlert('warning', 'Payment updated', 'The payment was updated, but its audit entry could not be saved.')
      } else {
        void showSweetToast('success', 'Pending payment updated successfully')
      }
      return
    }

    const { error } = await supabase
      .from('payments')
      .insert({
        loan_id: formData.loan_id,
        amount,
        payment_type: formData.payment_type,
        allocation_override_reason: formData.allocation_override_reason.trim() || null,
        method: formData.method,
        reference: formData.reference || null,
        received_at: receivedAt,
        recorded_by: user?.id,
        status: 'pending',
      })

    if (error) {
      console.error('Error creating payment:', error)
      void showSweetAlert('error', 'Payment not saved', error.message)
    } else {
      setShowForm(false)
      setEditingPaymentId(null)
      void showSweetToast('success', 'Payment saved as pending. Review it and post it when ready.')
      setFormData({
        loan_id: '',
        amount: '',
        payment_type: 'installment',
        method: 'cash',
        reference: '',
        received_at: new Date().toISOString().split('T')[0],
        allocation_override_reason: '',
      })
      setCurrentPage(1)
      fetchPayments()
    }
  }

  const startEditingPayment = (payment: Payment) => {
    if (payment.status !== 'pending') return
    setEditingPaymentId(payment.id)
    setFormData({
      loan_id: payment.loan_id,
      amount: String(payment.amount),
      payment_type: payment.payment_type || 'installment',
      method: payment.method,
      reference: payment.reference || '',
      received_at: new Date(payment.received_at).toISOString().split('T')[0],
      allocation_override_reason: payment.allocation_override_reason || '',
    })
    setShowForm(true)
  }

  const closeForm = () => {
    setShowForm(false)
    setEditingPaymentId(null)
    setFormData({
      loan_id: '',
      amount: '',
      payment_type: 'installment',
      method: 'cash',
      reference: '',
      received_at: new Date().toISOString().split('T')[0],
      allocation_override_reason: '',
    })
  }

  const statusColors: Record<string, string> = {
    pending: 'bg-yellow-100 text-yellow-800',
    confirmed: 'bg-green-100 text-green-800',
    rejected: 'bg-red-100 text-red-800',
    reversed: 'bg-slate-100 text-slate-700',
  }

  const formatSupabaseError = (error: {
    message?: string
    code?: string
    details?: string
    hint?: string
  }) => [
    error.message || String(error),
    error.code && `code: ${error.code}`,
    error.details && `details: ${error.details}`,
    error.hint && `hint: ${error.hint}`,
  ].filter(Boolean).join(' | ')

  const voidPendingPayment = async (payment: Payment) => {
    const confirmation = await Swal.fire<string>({
      icon: 'warning',
      title: 'Void pending payment?',
      text: 'The payment will be rejected and the reason will be recorded in the audit log.',
      input: 'textarea',
      inputLabel: 'Reason for voiding',
      inputPlaceholder: 'Enter a reason...',
      inputValidator: (value) => !value?.trim() ? 'Please provide a reason.' : undefined,
      showCancelButton: true,
      confirmButtonText: 'Void payment',
      cancelButtonText: 'Keep payment',
      confirmButtonColor: '#dc2626',
    })
    if (!confirmation.isConfirmed || !confirmation.value?.trim()) return
    const reason = confirmation.value.trim()

    setActingOnPaymentId(payment.id)
    const { error } = await supabase.rpc('void_pending_payment', {
      p_payment_id: payment.id,
      p_reason: reason.trim(),
    })
    if (error) {
      console.error('Error voiding pending payment:', error)
      void showSweetAlert('error', 'Could not void payment', error.message)
    } else {
      void showSweetToast('success', 'Payment voided successfully')
      await fetchPayments()
    }
    setActingOnPaymentId(null)
  }

  const postPendingPayment = async (payment: Payment) => {
    if (payment.payment_type === 'installment') {
      const { data: dueRows, error: previewError } = await supabase
        .from('loan_current_due')
        .select('due_date, principal_outstanding, interest_arrears, current_interest, penalty_outstanding')
        .eq('loan_id', payment.loan_id)
        .order('due_date', { ascending: true })

      if (previewError) {
        void showSweetAlert('error', 'Payment preview unavailable', previewError.message)
        return
      }

      const amount = Number(payment.amount)
      const receivedDate = payment.received_at.slice(0, 10)
      const penaltyDue = Number(dueRows?.[0]?.penalty_outstanding || 0)
      const penaltyAllocation = Math.min(amount, penaltyDue)
      const afterPenalty = amount - penaltyAllocation
      const pastDueInterest = (dueRows || [])
        .filter((row) => row.due_date <= receivedDate)
        .reduce((sum, row) => sum + Number(row.interest_arrears || 0) + Number(row.current_interest || 0), 0)
      const nextCurrentInterest = (dueRows || []).find((row) =>
        row.due_date > receivedDate && Number(row.interest_arrears || 0) + Number(row.current_interest || 0) > 0,
      )
      const interestDue = pastDueInterest + Number(nextCurrentInterest?.interest_arrears || 0)
        + Number(nextCurrentInterest?.current_interest || 0)
      const interestAllocation = Math.min(afterPenalty, interestDue)
      const principalOutstanding = Number(
        (loans.find((loan) => loan.id === payment.loan_id) as any)?.outstandingBalance || 0,
      )
      const principalAllocation = Math.min(
        Math.max(afterPenalty - interestAllocation, 0),
        principalOutstanding,
      )
      const unallocatedAmount = amount - penaltyAllocation - interestAllocation - principalAllocation
      if (unallocatedAmount > 0.009) {
        void showSweetAlert(
          'error',
          'Payment exceeds the amount owed',
          `The current total amount owed is ${formatCurrency(penaltyDue + interestDue + principalOutstanding)}. Reduce the payment amount before posting.`,
        )
        return
      }
      const confirmation = await Swal.fire({
        icon: 'question',
        title: 'Post this payment?',
        html: `Payment ${formatCurrency(amount)} will be applied as:<br />Penalty ${formatCurrency(penaltyAllocation)} · Interest ${formatCurrency(interestAllocation)} · Principal ${formatCurrency(principalAllocation)}<br />Principal outstanding after: ${formatCurrency(Math.max(principalOutstanding - principalAllocation, 0))}<br /><small>The database will recalculate the remaining schedule when the allocation changes the projection.</small>`,
        showCancelButton: true,
        confirmButtonText: 'Post payment',
        cancelButtonText: 'Review later',
        confirmButtonColor: '#4f46e5',
      })
      if (!confirmation.isConfirmed) return
    }

    setActingOnPaymentId(payment.id)
    const { error } = await supabase.rpc('record_payment', {
      p_payment_id: payment.id,
      p_loan_id: payment.loan_id,
      p_amount: payment.amount,
      p_received_at: payment.received_at,
    })

    if (error) {
      const errorMessage = formatSupabaseError(error)
      if (
        error.code === 'P0001'
        && error.message?.includes('Principal payment exceeds the remaining principal balance')
      ) {
        await fetchLoans()
        await fetchPayments()
        void showSweetAlert(
          'error',
          'Principal balance changed',
          'This pending payment is greater than the loan’s remaining principal. The latest balance has been refreshed. Edit the payment to the remaining amount or void it.',
        )
      } else {
        console.error(`Error posting pending payment: ${errorMessage}`)
        void showSweetAlert('error', 'Could not post payment', errorMessage)
      }
    } else {
      void showSweetToast('success', `${formatPaymentType(payment.payment_type)} payment posted to the loan ledger`)
      setCurrentPage(1)
      await fetchPayments()
      await fetchLoans()
    }
    setActingOnPaymentId(null)
  }

  const reverseConfirmedPayment = async (payment: Payment) => {
    const confirmation = await Swal.fire<string>({
      icon: 'warning',
      title: 'Reverse posted payment?',
      text: 'The payment stays in history and a reversal is added to the ledger.',
      input: 'textarea',
      inputLabel: 'Reason for reversal',
      inputPlaceholder: 'Enter a reason...',
      inputValidator: (value) => !value?.trim() ? 'A reason is required.' : undefined,
      showCancelButton: true,
      confirmButtonText: 'Reverse payment',
      cancelButtonText: 'Keep payment',
      confirmButtonColor: '#dc2626',
    })
    if (!confirmation.isConfirmed || !confirmation.value?.trim()) return

    setActingOnPaymentId(payment.id)
    const { error } = await supabase.rpc('reverse_payment', {
      p_payment_id: payment.id,
      p_reason: confirmation.value.trim(),
    })
    if (error) {
      void showSweetAlert('error', 'Could not reverse payment', error.message)
    } else {
      void showSweetToast('success', 'Payment reversal posted to the ledger')
      await fetchPayments()
      await fetchLoans()
    }
    setActingOnPaymentId(null)
  }

  const approveMinimumException = async (payment: Payment) => {
    const confirmation = await Swal.fire<string>({
      icon: 'warning',
      title: 'Approve below-interest payment?',
      text: 'Approval must be completed by an active admin other than the staff member who recorded this payment.',
      input: 'textarea',
      inputLabel: 'Approval reason',
      inputPlaceholder: 'Enter a reason...',
      inputValidator: (value) => !value?.trim() ? 'A reason is required.' : undefined,
      showCancelButton: true,
      confirmButtonText: 'Approve exception',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#b45309',
    })
    if (!confirmation.isConfirmed || !confirmation.value?.trim()) return
    setActingOnPaymentId(payment.id)
    const { error } = await supabase.rpc('approve_payment_minimum_exception', {
      p_payment_id: payment.id,
      p_reason: confirmation.value.trim(),
    })
    if (error) {
      void showSweetAlert('error', 'Could not approve exception', error.message)
    } else {
      void showSweetToast('success', 'Below-interest payment exception approved')
      await fetchPayments()
    }
    setActingOnPaymentId(null)
  }

  return (
    <div>
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-800 md:text-2xl">Payments</h1>
          <p className="mt-1 text-sm text-slate-500">Record payments, correct pending entries, and post them to the loan ledger.</p>
        </div>
        <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-2 w-full sm:w-auto">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm outline-none transition focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 sm:w-auto"
          >
            <option value="all">All Status</option>
            <option value="pending">Pending</option>
            <option value="confirmed">Confirmed</option>
            <option value="rejected">Rejected</option>
            <option value="reversed">Reversed</option>
          </select>
          <button
            onClick={() => setShowForm(true)}
            className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-200 transition hover:bg-indigo-700 md:text-base"
          >
            Record Payment
          </button>
        </div>
      </div>

      {showForm && (
        <div className="bg-white p-4 md:p-6 rounded-lg shadow border border-gray-200 mb-6">
            <h2 className="text-base md:text-lg font-semibold mb-4">
              {editingPaymentId ? 'Edit Pending Payment' : 'Record New Payment'}
            </h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Loan *
                </label>
                <select
                  required
                  value={formData.loan_id}
                  onChange={(e) => {
                    setFormData({ ...formData, loan_id: e.target.value })
                    setShowFullSchedule(false)
                  }}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Select a loan</option>
                  {loans.map((loan) => (
                    <option key={loan.id} value={loan.id}>
                      {(loan as any).borrowers?.full_name} - ₱{loan.principal.toLocaleString()}
                    </option>
                  ))}
                </select>
                {selectedLoan && (
                  <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/70 p-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-medium text-indigo-700">Current outstanding principal</p>
                        <p className="mt-1 text-lg font-semibold text-slate-900">
                          {selectedLoan.outstandingBalance == null
                            ? 'Balance unavailable'
                            : `₱${selectedLoan.outstandingBalance.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                        </p>
                      </div>
                      {projectedBalance != null && (
                        <div>
                          <p className="text-xs font-medium text-indigo-700">Estimated principal after payment</p>
                          <p className="mt-1 text-lg font-semibold text-slate-900">
                            ₱{projectedBalance.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </p>
                        </div>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-slate-600">
                      Estimate is based on the selected payment type. The posted ledger determines the final balance.
                    </p>
                  </div>
                )}
                {selectedLoan && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">Payment schedule</h3>
                        <p className="text-xs text-slate-500">Amounts remaining after payments already posted</p>
                      </div>
                      {loanSchedule.length > 0 && !scheduleLoading && (
                        <button
                          type="button"
                          aria-expanded={showFullSchedule}
                          onClick={() => setShowFullSchedule((isExpanded) => !isExpanded)}
                          className="self-start text-sm font-medium text-indigo-600 hover:text-indigo-800 sm:self-auto"
                        >
                          {showFullSchedule ? 'Hide full schedule' : `View full schedule (${loanSchedule.length})`}
                        </button>
                      )}
                    </div>

                    {scheduleLoading ? (
                      <p className="mt-3 text-sm text-slate-500">Loading schedule...</p>
                    ) : scheduleError ? (
                      <p className="mt-3 text-sm text-rose-600">{scheduleError}</p>
                    ) : nextScheduleItem ? (
                      <div className="mt-3 rounded-md bg-slate-50 p-3">
                        <p className="text-xs font-medium text-slate-600">
                          Next unpaid installment #{nextScheduleItem.installment_no} · Due{' '}
                          {new Date(`${nextScheduleItem.due_date}T00:00:00`).toLocaleDateString()}
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <p className="text-xs text-slate-500">Principal remaining</p>
                            <p className="text-sm font-semibold text-slate-900">
                              {formatCurrency(remainingScheduleAmounts(nextScheduleItem).principal)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Interest remaining</p>
                            <p className="text-sm font-semibold text-slate-900">
                              {formatCurrency(remainingScheduleAmounts(nextScheduleItem).interest)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Total installment due</p>
                            <p className="text-sm font-semibold text-indigo-700">
                              {formatCurrency(remainingScheduleAmounts(nextScheduleItem).total)}
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-slate-500">No remaining installments found for this loan.</p>
                    )}

                    {showFullSchedule && !scheduleLoading && loanSchedule.length > 0 && (
                      <div className="mt-3 overflow-x-auto rounded-md border border-slate-200">
                        <table className="min-w-full divide-y divide-slate-200 text-sm">
                          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2 font-medium">Installment</th>
                              <th className="px-3 py-2 font-medium">Due date</th>
                              <th className="px-3 py-2 text-right font-medium">Principal remaining</th>
                              <th className="px-3 py-2 text-right font-medium">Interest remaining</th>
                              <th className="px-3 py-2 text-right font-medium">Total due</th>
                              <th className="px-3 py-2 font-medium">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 bg-white">
                            {loanSchedule.map((item) => {
                              const amounts = remainingScheduleAmounts(item)
                              return (
                                <tr key={item.id}>
                                  <td className="whitespace-nowrap px-3 py-2">#{item.installment_no}</td>
                                  <td className="whitespace-nowrap px-3 py-2">
                                    {new Date(`${item.due_date}T00:00:00`).toLocaleDateString()}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right">{formatCurrency(amounts.principal)}</td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right">{formatCurrency(amounts.interest)}</td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium">{formatCurrency(amounts.total)}</td>
                                  <td className="whitespace-nowrap px-3 py-2 capitalize">{item.status}</td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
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
                  onChange={(e) => setFormData({ ...formData, amount: e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Payment Type *
                </label>
                <select
                  required
                  value={formData.payment_type}
                  onChange={(e) => setFormData({ ...formData, payment_type: e.target.value as PaymentType })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="principal">Principal override</option>
                  <option value="interest">Interest override</option>
                  <option value="penalty">Penalty override</option>
                  <option value="installment">Automatic allocation</option>
                </select>
                {formData.payment_type === 'installment' && (
                  <div className="mt-2 rounded-md bg-indigo-50 p-3 text-xs text-indigo-900">
                    <p>Automatically applies the payment to penalties and interest due through the received date, oldest first, then principal. Excess principal recalculates the remaining schedule.</p>
                    {nextScheduleAmounts && enteredAmount > 0 && (
                      <p className="mt-1 font-medium">
                        Estimated allocation: interest {formatCurrency(estimatedInstallmentInterest)} · principal {formatCurrency(estimatedInstallmentPrincipal)}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {formData.payment_type !== 'installment' && (
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Reason for manual allocation *</label>
                  <textarea
                    required
                    value={formData.allocation_override_reason}
                    onChange={(event) => setFormData({ ...formData, allocation_override_reason: event.target.value })}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    rows={2}
                  />
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Method *
                </label>
                <select
                  required
                  value={formData.method}
                  onChange={(e) => setFormData({ ...formData, method: e.target.value as any })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="e_wallet">E-Wallet</option>
                  <option value="check">Check</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Reference Number
                </label>
                <input
                  type="text"
                  value={formData.reference}
                  onChange={(e) => setFormData({ ...formData, reference: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Received Date *
                </label>
                <input
                  type="date"
                  required
                  value={formData.received_at}
                  onChange={(e) => setFormData({ ...formData, received_at: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row space-y-2 sm:space-y-0 sm:space-x-3">
              <button
                type="submit"
                className="px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700"
              >
                {editingPaymentId ? 'Save Changes' : 'Record Payment'}
              </button>
              <button
                type="button"
                onClick={closeForm}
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
        <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <div className="overflow-x-auto -mx-4 md:mx-0 px-4 md:px-0">
            <table className="w-full min-w-[900px] divide-y divide-slate-100">
              <thead className="bg-slate-50/80">
                <tr>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Borrower
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden sm:table-cell">
                    Type
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Amount
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden md:table-cell">
                    Method
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider hidden md:table-cell">
                    Reference
                  </th>
                  <th className="px-4 md:px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Received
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
                {payments.map((payment) => (
                  <tr key={payment.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-gray-900">
                        {(payment as any).loans?.borrowers?.full_name || 'Unknown'}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap hidden sm:table-cell">
                      <div className="text-sm text-gray-900">
                        {formatPaymentType(payment.payment_type)}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-gray-900">
                        ₱{payment.amount.toLocaleString()}
                      </div>
                      {payment.payment_type === 'installment' && (
                        <div className="mt-1 text-xs text-slate-500">
                          Interest {formatCurrency(payment.interest_allocated)} · Principal {formatCurrency(payment.principal_allocated)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap hidden md:table-cell">
                      <div className="text-sm text-gray-900 capitalize">
                        {payment.method.replace('_', ' ')}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap hidden md:table-cell">
                      <div className="text-sm text-gray-900">{payment.reference || '-'}</div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="text-sm text-gray-900">
                        {new Date(payment.received_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-1 text-xs rounded-full ${statusColors[payment.status]}`}
                      >
                        {payment.status}
                      </span>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <a
                        href={`/loans/${payment.loan_id}`}
                        className="mr-3 text-indigo-600 hover:text-indigo-800"
                      >
                        View loan
                      </a>
                      {payment.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={actingOnPaymentId === payment.id}
                            onClick={() => startEditingPayment(payment)}
                            className="mr-3 text-indigo-600 hover:text-indigo-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={actingOnPaymentId === payment.id}
                            onClick={() => postPendingPayment(payment)}
                            className="mr-3 text-green-600 hover:text-green-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {actingOnPaymentId === payment.id ? 'Processing…' : 'Post'}
                          </button>
                          <button
                            type="button"
                            disabled={actingOnPaymentId === payment.id}
                            onClick={() => voidPendingPayment(payment)}
                            className="text-rose-600 hover:text-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {actingOnPaymentId === payment.id ? 'Processing…' : 'Void'}
                          </button>
                          {payment.payment_type === 'installment' && (
                            <button
                              type="button"
                              disabled={actingOnPaymentId === payment.id}
                              onClick={() => approveMinimumException(payment)}
                              className="ml-3 text-amber-700 hover:text-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              Approve exception
                            </button>
                          )}
                        </>
                      )}
                      {payment.status === 'confirmed' && (
                        <button
                          type="button"
                          disabled={actingOnPaymentId === payment.id}
                          onClick={() => reverseConfirmedPayment(payment)}
                          className="text-rose-600 hover:text-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {payments.length === 0 && (
            <div className="text-center py-8 text-gray-500">No payments found</div>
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
