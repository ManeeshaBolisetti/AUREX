import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import ExportButtons from './ExportButtons'
import { apiRequest } from '../../api/client'
import { formatDate, formatRupees, todayText } from '../../money'
import { PERIOD_CHOICES, periodFor } from './periods'

const money = (paise) => `Rs. ${formatRupees(paise)}`
const percent = (bp) => `${(bp / 100).toFixed(2)}%`
const DATE = /^\d{4}-\d{2}-\d{2}$/

// One line of the report: a label and an amount.
function Row({ label, value, strong }) {
  return (
    <tr>
      <td>{strong ? <strong>{label}</strong> : label}</td>
      <td className="number-cell">{strong ? <strong>{value}</strong> : value}</td>
    </tr>
  )
}

// Profit and loss for a period, shown exactly as the shop computer worked it out from the saved
// invoices, stock costs and expenses.
export default function ProfitLossPanel({ reloadKey }) {
  const [period, setPeriod] = useState(() => periodFor('month', todayText()))
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const complete = DATE.test(period.from) && DATE.test(period.to)

  useEffect(() => {
    if (!complete) return undefined
    let stillShown = true
    apiRequest(`/api/reports/profit-loss?${new URLSearchParams({ from: period.from, to: period.to })}`)
      .then((answer) => { if (stillShown) { setData(answer); setError('') } })
      .catch((problem) => { if (stillShown) { setData(null); setError(problem.message) } })
    return () => { stillShown = false }
  }, [period, complete, reloadKey])

  const choose = (choice) => setPeriod(periodFor(choice, todayText()))
  const change = (field) => (event) => setPeriod((old) => ({ ...old, [field]: event.target.value }))

  return (
    <>
      <section className="card">
        <h2>Period</h2>
        <div className="tabs" role="group" aria-label="Quick periods">
          {PERIOD_CHOICES.map(([choice, label]) => <button key={choice} type="button" className="tab" onClick={() => choose(choice)}>{label}</button>)}
        </div>
        <div className="fields-row">
          <Field label="From" id="report-from" type="date" value={period.from} max={todayText()} onChange={change('from')} />
          <Field label="To" id="report-to" type="date" value={period.to} max={todayText()} onChange={change('to')} />
        </div>
        {!complete && <Notice kind="error">Choose both dates.</Notice>}
      </section>

      <Notice kind="error">{error}</Notice>
      {!data && !error && complete && <p className="muted">Loading...</p>}
      {data && (
        <>
          <section className="card">
            <div className="card-heading">
              <h2>{formatDate(data.from)} to {formatDate(data.to)}</h2>
              <ExportButtons reportKey="profit-loss" query={{ from: data.from, to: data.to }} />
            </div>
            <table aria-label="Profit and loss">
              <tbody>
                <Row label={`Sales (${data.sales.invoiceCount} invoice${data.sales.invoiceCount === 1 ? '' : 's'}, without tax)`} value={money(data.sales.revenuePaise)} />
                <Row label="Cost of the goods sold" value={money(data.costOfGoodsPaise)} />
                <Row label="Gross profit" value={money(data.grossProfitPaise)} strong />
                <Row label="Expenses" value={money(data.expenses.totalPaise)} />
                <Row label={data.netProfitPaise < 0 ? 'Net loss' : 'Net profit'} value={money(data.netProfitPaise)} strong />
              </tbody>
            </table>
            {data.grossMarginBp !== null && <p className="hint">Gross profit is {percent(data.grossMarginBp)} of sales.</p>}
            {data.withoutCost.lineCount > 0 && (
              <Notice kind="info">{`${data.withoutCost.lineCount} made-to-order line${data.withoutCost.lineCount === 1 ? '' : 's'} worth ${money(data.withoutCost.valuePaise)} did not come from stock, so no metal cost is recorded for ${data.withoutCost.lineCount === 1 ? 'it' : 'them'} and the full value counts as profit.`}</Notice>
            )}
          </section>

          <section className="card">
            <h2>Sales</h2>
            <table aria-label="Sales breakdown">
              <tbody>
                <Row label="Value of the items" value={money(data.sales.itemsTotalPaise)} />
                <Row label="Discounts given" value={`- ${money(data.sales.discountPaise)}`} />
                <Row label="Other charges" value={money(data.sales.otherChargesPaise)} />
                <Row label="Sales" value={money(data.sales.revenuePaise)} strong />
                <Row label="Tax collected (not part of sales)" value={money(data.sales.taxPaise)} />
              </tbody>
            </table>
            <p className="hint">Of these sales, {money(data.sales.oldGoldCreditPaise)} was paid with old gold and {money(data.sales.advanceAppliedPaise)} with advances. Cancelled invoices are left out.</p>
          </section>

          <section className="card">
            <h2>Expenses by category</h2>
            {data.expenses.byCategory.length === 0 ? <p className="muted">No expenses in this period.</p> : (
              <table>
                <thead><tr><th>Category</th><th className="number-cell">Entries</th><th className="number-cell">Amount</th></tr></thead>
                <tbody>
                  {data.expenses.byCategory.map((row) => <tr key={row.category}><td>{row.category}</td><td className="number-cell">{row.count}</td><td className="number-cell">{money(row.amountPaise)}</td></tr>)}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h2>Money in and out</h2>
            <table aria-label="Money in and out">
              <tbody>
                <Row label="Received from customers" value={money(data.cash.receivedFromCustomersPaise)} />
                <Row label="Paid to customers (refunds and old gold bought)" value={`- ${money(data.cash.paidToCustomersPaise)}`} />
                <Row label="Paid to suppliers" value={`- ${money(data.cash.paidToSuppliersPaise)}`} />
                <Row label="Expenses paid" value={`- ${money(data.cash.expensesPaise)}`} />
                <Row label="Money left over" value={money(data.cash.netPaise)} strong />
              </tbody>
            </table>
            <p className="hint">Payments made in this period, including reversals. Invoices in this period still have {money(data.receivables.stillToReceivePaise)} to be received.</p>
          </section>

          <section className="card">
            <h2>Profit on each invoice</h2>
            {data.invoices.length === 0 ? <p className="muted">No invoices in this period.</p> : (
              <table>
                <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th className="number-cell">Sales</th><th className="number-cell">Cost</th><th className="number-cell">Profit</th></tr></thead>
                <tbody>
                  {data.invoices.map((row) => (
                    <tr key={row.id}>
                      <td>{row.number}</td>
                      <td>{formatDate(row.date)}</td>
                      <td>{row.customerName}</td>
                      <td className="number-cell">{money(row.revenuePaise)}</td>
                      <td className="number-cell">{money(row.costPaise)}</td>
                      <td className="number-cell">{money(row.profitPaise)}{row.hasUncostedLines ? ' *' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data.invoices.some((row) => row.hasUncostedLines) && <p className="hint">* includes made-to-order lines with no recorded cost.</p>}
            {data.invoicesShown < data.sales.invoiceCount && <p className="hint">Showing the first {data.invoicesShown} invoices.</p>}
          </section>
        </>
      )}
    </>
  )
}
