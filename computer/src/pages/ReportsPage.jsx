import { useState } from 'react'
import PairComputerForm from '../components/PairComputerForm'
import ExpensesPanel from '../components/reports/ExpensesPanel'
import ProfitLossPanel from '../components/reports/ProfitLossPanel'
import ReportTablePanel from '../components/reports/ReportTablePanel'
import { useAuth } from '../auth/useAuth'

// The tabs that show a table built by the shop computer (and can be downloaded as Excel or PDF).
const TABLE_TABS = {
  Sales: { key: 'sales', period: true },
  'Stock by item': { key: 'stock-items' },
  'Stock by weight': { key: 'stock-weight' },
  'Expense report': { key: 'expenses', period: true, groups: true },
  'Customer dues': { key: 'customer-dues' },
  Payments: { key: 'payments', period: true },
  'Old gold': { key: 'old-gold', period: true },
  Orders: { key: 'orders', period: true },
  Audit: { key: 'audit', period: true },
}
const TABS = ['Profit and loss', 'Expenses', ...Object.keys(TABLE_TABS)]

// Reports: profit and loss for any period, the shop expenses behind it, and the other reports.
// Every figure is worked out by the shop computer from saved records, and every report can be
// downloaded as Excel or PDF with exactly the figures shown.
export default function ReportsPage() {
  const { computerApproved } = useAuth()
  const [tab, setTab] = useState('Profit and loss')
  const [reloadKey, setReloadKey] = useState(0)
  const changed = () => setReloadKey((key) => key + 1)

  if (!computerApproved) return <PairComputerForm />
  const table = TABLE_TABS[tab]
  return (
    <>
      <h1>Reports</h1>
      <p className="muted">Profit figures are private to the shop computer and are not shown on the phone.</p>
      <nav className="tabs" aria-label="Report sections">
        {TABS.map((name) => <button key={name} type="button" className={name === tab ? 'tab active' : 'tab'} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
      {tab === 'Profit and loss' && <ProfitLossPanel reloadKey={reloadKey} />}
      {tab === 'Expenses' && <ExpensesPanel onChanged={changed} />}
      {table && <ReportTablePanel key={table.key} reportKey={table.key} period={table.period} groups={table.groups} reloadKey={reloadKey} />}
    </>
  )
}
