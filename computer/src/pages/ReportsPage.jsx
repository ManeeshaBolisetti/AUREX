import { useState } from 'react'
import PairComputerForm from '../components/PairComputerForm'
import ExpensesPanel from '../components/reports/ExpensesPanel'
import ProfitLossPanel from '../components/reports/ProfitLossPanel'
import { useAuth } from '../auth/useAuth'

const TABS = ['Profit and loss', 'Expenses']

// Reports: profit and loss for any period, and the shop expenses behind it. Every figure is
// worked out by the shop computer from saved invoices, stock costs and expenses.
export default function ReportsPage() {
  const { computerApproved } = useAuth()
  const [tab, setTab] = useState('Profit and loss')
  const [reloadKey, setReloadKey] = useState(0)
  const changed = () => setReloadKey((key) => key + 1)

  if (!computerApproved) return <PairComputerForm />
  return (
    <>
      <h1>Reports</h1>
      <p className="muted">Profit figures are private to the shop computer and are not shown on the phone.</p>
      <nav className="tabs" aria-label="Report sections">
        {TABS.map((name) => <button key={name} type="button" className={name === tab ? 'tab active' : 'tab'} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
      {tab === 'Profit and loss' && <ProfitLossPanel reloadKey={reloadKey} />}
      {tab === 'Expenses' && <ExpensesPanel onChanged={changed} />}
    </>
  )
}
