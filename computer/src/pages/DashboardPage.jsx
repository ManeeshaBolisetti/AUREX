import { useEffect, useState } from 'react'
import { fetchHealth } from '../api/health'
import StatusCard from '../components/StatusCard'
import { useAuth } from '../auth/useAuth'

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

export default function DashboardPage() {
  const { user, computerApproved, computerName } = useAuth()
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
    <>
      <h1>Dashboard</h1>
      <p className="muted">Welcome, {user.displayName}. Shop figures arrive in later phases.</p>

      <StatusCard kind={state.kind} title="Backend and database" message={state.message} details={state.details} />

      <StatusCard
        kind={computerApproved ? 'connected' : 'failed'}
        label={computerApproved ? 'Approved' : 'Not approved'}
        title="This computer"
        message={computerApproved
          ? `"${computerName}" is approved for orders, invoices, payments and staff changes.`
          : 'This computer is not approved. Open Computers to approve it with a code.'}
      />

      <div className="actions">
        <button type="button" className="button" onClick={checkAgain} disabled={state.kind === 'checking'}>
          Check again
        </button>
        {state.checkedAt && <span className="muted">Last checked: {state.checkedAt.toLocaleTimeString()}</span>}
      </div>
    </>
  )
}
