import Decimal from "decimal.js"
import { buildEstimate } from "./estimate"
import { generateSchedule } from "./engine"
import { STANDARD_MONTHLY_RATE } from "./estimate"

describe("buildEstimate", () => {
  it("matches the loan engine row by row", () => {
    const estimate = buildEstimate({ amount: 20_000, months: 6, style: "EQUAL_PAYMENT" })
    const expected = generateSchedule({
      principal: new Decimal(20_000),
      rate: STANDARD_MONTHLY_RATE,
      months: 6,
      style: "EQUAL_PAYMENT",
      startDate: new Date(),
    })

    expect(estimate.rows).toHaveLength(expected.length)
    estimate.rows.forEach((row, index) => {
      expect(row.month).toBe(index + 1)
      expect(row.interest.eq(expected[index].interestDue)).toBe(true)
      expect(row.principal.eq(expected[index].principalDue)).toBe(true)
      expect(row.payment.eq(expected[index].totalDue)).toBe(true)
      expect(row.balance.eq(expected[index].balanceAfter)).toBe(true)
    })
  })
})
