import { useEffect, useState } from 'react'
import { apiRequest } from '../api/client'
import { fetchHealth } from '../api/health'
import Notice from '../components/Notice'
import StatusCard from '../components/StatusCard'
import { useAuth } from '../auth/useAuth'
import { formatDate, formatGrams, formatRupees } from '../money'

const CHECKING = { kind: 'checking', message: 'Contacting the backend...', details: null, checkedAt: null }
const money = (paise) => `Rs. ${formatRupees(paise)}`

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

function Figure({ label, value, note, warn }) {
  return (
    <div className={warn ? 'figure figure-warn' : 'figure'}>
      <div className="figure-label">{label}</div>
      <div className="figure-value">{value}</div>
      {note && <div className="figure-note">{note}</div>}
    </div>
  )
}

function backupProblem(backup) {
  if (!backup) return 'No backup has been made yet. In the backend folder run: npm.cmd run backup:now'
  if (backup.status === 'failed') return 'The last backup failed. Run npm.cmd run backup:now in the backend folder and read its message.'
  if (backup.status === 'completed' && backup.verification === 'failed') return 'The last backup could not be verified. Do not rely on it; make a new one with npm.cmd run backup:now.'
  if (backup.externalCopy === 'failed' || backup.externalCopy === 'drive_missing') return 'The last backup was not copied to the external drive. Connect the drive and run npm.cmd run backup:now.'
  return ''
}

// Today's figures, all read from the saved records by the shop computer. Profit is on Reports.
function Figures({ data }) {
  const staleRates = data.rates.filter((rate) => !rate.isToday)
  const problem = backupProblem(data.lastBackup)
  return (
    <>
      <section className="card">
        <h2>Today's rates</h2>
        {data.rates.length === 0 ? <p className="muted">No rates saved yet. Enter them on the Rates page.</p> : (
          <table>
            <thead><tr><th>Metal</th><th>Purity</th><th className="number-cell">Rate per gram</th><th>Date</th></tr></thead>
            <tbody>
              {data.rates.map((rate) => (
                <tr key={rate.id}><td>{rate.metalName}</td><td>{rate.purity}</td><td className="number-cell">{money(rate.ratePerGramPaise)}</td><td>{formatDate(rate.effectiveDate)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        {staleRates.length > 0 && <Notice kind="info">{`${staleRates.map((rate) => `${rate.metalName} ${rate.purity}`).join(', ')} ${staleRates.length === 1 ? 'has' : 'have'} no rate for today. Enter today's rate on the Rates page.`}</Notice>}
      </section>

      <div className="figure-grid" aria-label="Shop figures">
        <Figure label="Sales today" value={money(data.sales.today.totalPaise)} note={`${data.sales.today.count} invoice${data.sales.today.count === 1 ? '' : 's'}`} />
        <Figure label="Sales this month" value={money(data.sales.month.totalPaise)} note={`${data.sales.month.count} invoice${data.sales.month.count === 1 ? '' : 's'}`} />
        <Figure label="Received today" value={money(data.sales.receivedTodayPaise)} note="from customers, after refunds" />
        <Figure label="Still to receive" value={money(data.outstanding.totalPaise)} note={`${data.outstanding.customerCount} customer${data.outstanding.customerCount === 1 ? '' : 's'}, ${data.outstanding.invoiceCount} invoice${data.outstanding.invoiceCount === 1 ? '' : 's'}`} />
        <Figure label="Orders in progress" value={data.orders.pending} note={`${data.orders.ready} ready to hand over`} />
        <Figure label="Orders late" value={data.orders.overdue} note={`${data.orders.dueSoon} more due within 7 days`} warn={data.orders.overdue > 0} />
      </div>

      <section className="card">
        <h2>Stock in the shop</h2>
        {data.stock.length === 0 ? <p className="muted">No stock yet.</p> : (
          <table>
            <thead><tr><th>Metal</th><th>Purity</th><th className="number-cell">Pieces</th><th className="number-cell">Weight (g)</th></tr></thead>
            <tbody>
              {data.stock.map((row) => (
                <tr key={`${row.metalCode}-${row.purity}`}><td>{row.metal}</td><td>{row.purity}</td><td className="number-cell">{row.pieces}</td><td className="number-cell">{formatGrams(row.weightMg)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="hint">Pieces are counted items; weight includes metal kept in pools.</p>
      </section>

      <section className="card">
        <h2>Old gold held</h2>
        {data.oldGold.length === 0 ? <p className="muted">No old gold is being held.</p> : (
          <table>
            <thead><tr><th>Metal</th><th>Purity</th><th className="number-cell">Weight (g)</th></tr></thead>
            <tbody>
              {data.oldGold.map((row) => <tr key={`${row.metalCode}-${row.purity}`}><td>{row.metal}</td><td>{row.purity}</td><td className="number-cell">{formatGrams(row.weightMg)}</td></tr>)}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Latest backup</h2>
        {data.lastBackup ? (
          <p>{data.lastBackup.type === 'automatic' ? 'Automatic' : 'Manual'} backup, {data.lastBackup.status}, on {new Date(data.lastBackup.at).toLocaleString()}. Checked: {data.lastBackup.verification === 'ok' ? 'yes' : 'no'}. External drive copy: {data.lastBackup.externalCopy === 'copied' ? 'done' : 'not done'}.</p>
        ) : <p className="muted">No backup yet.</p>}
        {problem && <Notice kind="error">{problem}</Notice>}
      </section>
    </>
  )
}

export default function DashboardPage() {
  const { user, computerApproved, computerName } = useAuth()
  const [state, setState] = useState(CHECKING)
  const [figures, setFigures] = useState(null)
  const [figuresError, setFiguresError] = useState('')
  // Changing this number makes the effect below ask the backend again.
  const [checkNumber, setCheckNumber] = useState(0)

  useEffect(() => {
    let stillShown = true
    fetchHealth().then((result) => {
      if (stillShown) setState(describeHealth(result))
    })
    apiRequest('/api/dashboard')
      .then((answer) => { if (stillShown) { setFigures(answer); setFiguresError('') } })
      .catch((problem) => { if (stillShown) setFiguresError(problem.message) })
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
      <p className="muted">Welcome, {user.displayName}.{figures ? ` Figures for ${formatDate(figures.today)}.` : ''}</p>

      {figuresError && <Notice kind="info">{`The shop figures could not be loaded: ${figuresError}`}</Notice>}
      {figures && <Figures data={figures} />}

      <h2>System</h2>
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
