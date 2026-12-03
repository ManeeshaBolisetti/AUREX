import { useState } from 'react'
import PairComputerForm from '../components/PairComputerForm'
import HistoryPanel from '../components/payments/HistoryPanel'
import OutstandingPanel from '../components/payments/OutstandingPanel'
import SuppliersPanel from '../components/payments/SuppliersPanel'
import { useAuth } from '../auth/useAuth'

const TABS = ['Who owes', 'Payment history', 'Suppliers']

// Money in and out: customers who still owe, every payment (with reversals), and suppliers.
// Taking a payment for an invoice is done on the invoice itself.
export default function PaymentsPage() {
  const { computerApproved } = useAuth()
  const [tab, setTab] = useState('Who owes')
  const [reloadKey, setReloadKey] = useState(0)
  const changed = () => setReloadKey((key) => key + 1)

  if (!computerApproved) return <PairComputerForm />
  return (
    <>
      <h1>Payments</h1>
      <p className="muted">Every payment is kept for good. A wrong entry is cancelled with a reversal, never deleted. Money received for an invoice is recorded on the invoice.</p>
      <nav className="tabs" aria-label="Payment sections">
        {TABS.map((name) => <button key={name} type="button" className={name === tab ? 'tab active' : 'tab'} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
      {tab === 'Who owes' && <OutstandingPanel reloadKey={reloadKey} />}
      {tab === 'Payment history' && <HistoryPanel onChanged={changed} reloadKey={reloadKey} />}
      {tab === 'Suppliers' && <SuppliersPanel onChanged={changed} reloadKey={reloadKey} />}
    </>
  )
}
