import Decimal from "decimal.js"
import { generateSchedule } from "./engine"
import type { RepaymentStyle } from "./types"
import { clientConfig } from "../client-config"

export const STANDARD_MONTHLY_RATE = new Decimal(clientConfig.defaultMonthlyRate)

export function buildEstimate({ amount, months, style }: { amount: number | string | Decimal; months: number; style: RepaymentStyle }) {
  const schedule = generateSchedule({
    principal: new Decimal(amount),
    rate: STANDARD_MONTHLY_RATE,
    months,
    style,
    startDate: new Date(),
  })
  const rows = schedule.map((row, index) => ({
    month: style === "LUMP_SUM" ? months : index + 1,
    interest: row.interestDue,
    principal: row.principalDue,
    payment: row.totalDue,
    balance: row.balanceAfter,
  }))
  const totalInterest = rows.reduce((total, row) => total.add(row.interest), new Decimal(0)).toDecimalPlaces(2)
  const totalRepay = rows.reduce((total, row) => total.add(row.payment), new Decimal(0)).toDecimalPlaces(2)
  return { rows, firstPayment: rows[0]?.payment ?? new Decimal(0), totalInterest, totalRepay }
}
