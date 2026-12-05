import { buildOverview, calculateFee } from './overview-core';
import { getSampleData } from './sample-data';

describe('platform overview calculations',()=>{
  it('rounds lender fees half up to cents without floating point arithmetic',()=>{
    expect(calculateFee('201.00','0.0050')).toBe('1.01');
    expect(calculateFee('820000.00','0.0050')).toBe('4100.00');
  });
  it('matches the October reference data and attention list',()=>{
    const data=getSampleData();
    const overview=buildOverview({...data,period:'2026-10',latestVersion:'1.5.0',now:new Date('2026-12-05T00:00:00Z')});
    expect(overview.cards.feeIncome).toBe('9420.00');
    expect(overview.cards.unpaidFees).toBe('5320.00');
    expect(overview.cards.openInvoices).toBe(2);
    expect(overview.cards.activeLenders).toBe(3);
    expect(overview.cards.reportedLenders).toBe(3);
    expect(overview.cards.collected).toBe('1884000.00');
    expect(overview.attention.map(x=>`${x.name}:${x.tag}`)).toEqual(['Dela Cruz Lending:Unpaid','Reyes Micro Loans:Old version']);
    expect(overview.chart.map(x=>x.fee)).toEqual(['3100.00','4800.00','6200.00','7500.00','8400.00','9420.00']);
  });
  it('excludes waived fees and uses Decimal rounding for percentages',()=>{
    const input=getSampleData();
    input.invoices.push({...input.invoices[0],lender_id:'cebu',period_start:'2026-10-01',fee_amount:'999.99',status:'waived'});
    input.reports.push({...input.reports[0],period_start:'2026-09-01',collected:'1000000'});
    const view=buildOverview({...input,period:'2026-10',latestVersion:'1.5.0',now:new Date('2026-12-05T00:00:00Z')});
    expect(view.cards.feeIncome).toBe('9420.00');
    expect(view.cards.trendPercent).toBe(88.4);
  });
});
