import { useCallback, useEffect, useState } from 'react'
import PairComputerForm from '../components/PairComputerForm'
import Notice from '../components/Notice'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'

const TYPE = { automatic: 'Daily (automatic)', manual: 'Manual' }
const COPY = { copied: 'Copied', failed: 'Copy failed', drive_missing: 'Drive not found', not_attempted: 'Not tried' }
const CHECK = { ok: 'Checked, healthy', failed: 'Check failed', not_verified: 'Not checked' }

const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
const size = (bytes) => (bytes === null || bytes === undefined ? '' : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

// What the "Check again" button found, in plain words.
function describeCheck(result) {
  const part = { ok: 'healthy', failed: 'damaged', missing: 'missing', not_copied: 'not copied' }
  return `${result.fileName}: on this PC ${part[result.local]}; on the external drive ${part[result.external]}.`
}

// Backups: the history, any problems, a button to back up now, and a button to check a saved
// backup again. Restoring is deliberately not here: it replaces the whole database, so it is a
// server command done with the backend stopped.
export default function BackupsPage() {
  const { computerApproved } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => apiRequest('/api/backups')
    .then((answer) => setData(answer))
    .catch((problem) => setError(problem.message)), [])

  useEffect(() => { if (computerApproved) load() }, [computerApproved, load])

  async function run(path, onDone) {
    setBusy(true)
    setMessage(null)
    setError('')
    try {
      onDone(await apiRequest(path, { method: 'POST' }))
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
      load()
    }
  }

  if (!computerApproved) return <PairComputerForm />
  return (
    <>
      <h1>Backups</h1>
      <p className="muted">A backup is a safe, checked copy of all shop records. One is made every night, and each one is also copied to the external drive.</p>
      <Notice kind="error">{error}</Notice>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}

      {data && data.alerts.map((alert) => <Notice key={alert.code} kind={alert.level === 'error' ? 'error' : 'info'}>{alert.message}</Notice>)}
      {data && data.alerts.length === 0 && <Notice kind="success">Backups are healthy: a recent backup exists, it was checked, and it is on the external drive.</Notice>}

      <section className="card">
        <div className="card-heading">
          <h2>Back up now</h2>
          <button type="button" className="button" disabled={busy} onClick={() => run('/api/backups', (result) => setMessage({ kind: 'success', text: `Backup saved: ${result.fileName}.` }))}>
            {busy ? 'Working...' : 'Back up now'}
          </button>
        </div>
        <p className="hint">Restoring a backup replaces the whole database, so it is never done from this website.         it is done by the person looking after the PC with the backend stopped: see docs/tests/manual-test-phases-17-19.md.</p>
      </section>

      <section className="card">
        <h2>Backup history</h2>
        {!data && !error && <p className="muted">Loading...</p>}
        {data && data.history.length === 0 && <p className="muted">No backups yet.</p>}
        {data && data.history.length > 0 && (
          <table aria-label="Backup history">
            <thead><tr><th>When</th><th>Kind</th><th>Result</th><th>Size</th><th>Check</th><th>External drive</th><th /></tr></thead>
            <tbody>
              {data.history.map((row) => (
                <tr key={row.id}>
                  <td>{when(row.createdAt)}</td>
                  <td>{TYPE[row.type]}</td>
                  <td>{row.status === 'completed' ? 'Saved' : row.status === 'failed' ? `Failed: ${row.problem || ''}` : 'Started'}</td>
                  <td className="number-cell">{size(row.sizeBytes)}</td>
                  <td>{CHECK[row.verification]}</td>
                  <td>{COPY[row.externalCopy]}</td>
                  <td>
                    {row.status === 'completed' && (
                      <button type="button" className="link-button" disabled={busy} aria-label={`Check ${row.fileName} again`} onClick={() => run(`/api/backups/${row.id}/verify`, (result) => setMessage({ kind: result.ok ? 'success' : 'error', text: describeCheck(result) }))}>Check again</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
