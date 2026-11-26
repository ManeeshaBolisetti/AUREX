import { useEffect, useState } from 'react'
import { fetchHealth } from './api/health'
import StatusCard from './components/StatusCard'

// Pages planned for later phases are shown but switched off.
const pages = ['Dashboard', 'Stock', 'Orders', 'Estimates', 'Invoices', 'Customers', 'Payments', 'Reports']

const CHECKING = { kind: 'checking', message: 'Contacting the backend...', details: null, checkedAt: null }

// Turns the backend's answer into what the screen shows.
function describeHealth(result) {
  if (!result.connected) {
    return { kind: 'failed', message: result.message, details: null, checkedAt: new Date() }
  }
  return {
    kind: 'connected',
    message: 'The backend and its database are working.',
    details: [
      ['Database', 'SQLite'],
      ['SQLite version', result.info.sqliteVersion],
      ['Foreign keys', result.info.foreignKeys ? 'On' : 'Off'],
    ],
    checkedAt: new Date(),
  }
}

export default function App() {
  const [state, setState] = useState(CHECKING)
  // Changing this number makes the effect below ask the backend again.
  const [checkNumber, setCheckNumber] = useState(0)

  useEffect(() => {
    let stillShown = true
    fetchHealth().then((result) => {
      if (stillShown) setState(describeHealth(result))
    })
    return () => {
      stillShown = false
    }
  }, [checkNumber])

  function checkAgain() {
    setState(CHECKING)
    setCheckNumber((number) => number + 1)
  }

  return (
    <div className="layout">
      <aside>
        <div className="brand">
          <span className="brand-mark">A</span>
          <span>AUREX</span>
        </div>
        <div className="tagline">SHOP MANAGER</div>
        <nav aria-label="Main menu">
          {pages.map((page) => (
            <button key={page} type="button" className={page === 'Dashboard' ? 'nav-item active' : 'nav-item'} disabled={page !== 'Dashboard'}>
              {page}
            </button>
          ))}
        </nav>
      </aside>

      <main>
        <h1>Dashboard</h1>
        <p className="muted">Phase 3 starter: checks the connection to the backend. Shop figures arrive in later phases.</p>

        <StatusCard kind={state.kind} title="Backend and database" message={state.message} details={state.details} />

        <div className="actions">
          <button type="button" className="button" onClick={checkAgain} disabled={state.kind === 'checking'}>
            Check again
          </button>
          {state.checkedAt && <span className="muted">Last checked: {state.checkedAt.toLocaleTimeString()}</span>}
        </div>
      </main>
    </div>
  )
}
