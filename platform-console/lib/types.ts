export type Report = { lender_id: string; period_start: string; collected: string; excluded: string; active_loans: number; active_borrowers: number; overdue_amount: string; app_version: string | null; received_at: string };
export type Lender = { id: string; name: string; status: string; fee_rate: string; latest_version_seen: string | null };
export type Invoice = { lender_id: string; period_start: string; basis_amount: string; fee_rate: string; fee_amount: string; status: 'draft'|'issued'|'paid'|'waived'; issued_at: string | null; note: string | null };
export type OverviewData = {
  selectedPeriod: string; latestPeriod: string | null; noReports: boolean; sample: boolean;
  cards: { feeIncome: string; unpaidFees: string; openInvoices: number; activeLenders: number; reportedLenders: number; collected: string; previousCollected: string; trendPercent: number | null; activeLoans: number; activeBorrowers: number; overdue: string; excluded: string; feeHelper: string };
  chart: { month: string; fee: string; collected: string }[];
  lenderRows: { id: string; name: string; collected: string; excluded: string; fee: string; status: string }[];
  attention: { lenderId: string; name: string; title: string; detail: string; tag: string }[];
};
