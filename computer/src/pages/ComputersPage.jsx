import { useEffect, useState } from 'react'
import Notice from '../components/Notice'
import PairComputerForm from '../components/PairComputerForm'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'

const formatTime = (iso) => (iso ? new Date(iso).toLocaleString() : 'Never')

export default function ComputersPage() {
  const { computerApproved, computerName, refresh } = useAuth()
  const [devices, setDevices] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [code, setCode] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!computerApproved) return undefined
    let stillShown = true
    apiRequest('/api/devices')
      .then((data) => { if (stillShown) { setDevices(data.devices); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [computerApproved, reloadNumber])

  if (!computerApproved) return <PairComputerForm />

  async function createCode() {
    setError('')
    try {
      setCode(await apiRequest('/api/devices/pairing-codes', { method: 'POST' }))
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function revoke(device) {
    if (!window.confirm(`Switch off "${device.name}"? It will no longer be able to do orders, invoices, payments or staff changes.`)) return
    setError('')
    try {
      await apiRequest(`/api/devices/${device.id}/revoke`, { method: 'POST' })
      setReloadNumber((number) => number + 1)
      // If this was the computer being used, the page now shows the approval form.
      await refresh()
    } catch (problem) {
      setError(problem.message)
    }
  }

  return (
    <>
      <h1>Computers</h1>
      <p className="muted">Only approved computers can do orders, invoices, payments and staff changes. This computer: <strong>{computerName}</strong>.</p>

      <section className="card">
        <h2>Approve another computer</h2>
        <p className="muted">Create a code, then open this website on the other computer, sign in, and enter the code there. The code works once and expires in 10 minutes.</p>
        <button type="button" className="button" onClick={createCode}>Create a code</button>
        {code && (
          <div className="code-box">
            <span className="code">{code.code}</span>
            <span className="muted">Expires at {new Date(code.expiresAt).toLocaleTimeString()}</span>
          </div>
        )}
      </section>

      <Notice kind="error">{error || loadError}</Notice>

      <section className="card">
        <h2>Approved computers</h2>
        {!devices && !loadError && <p className="muted">Loading...</p>}
        {devices && (
          <table>
            <thead>
              <tr><th>Name</th><th>Approved by</th><th>Approved on</th><th>Last used</th><th>Status</th><th /></tr>
            </thead>
            <tbody>
              {devices.map((device) => (
                <tr key={device.id}>
                  <td>{device.name}</td>
                  <td>{device.approvedBy}</td>
                  <td>{formatTime(device.approvedAt)}</td>
                  <td>{formatTime(device.lastSeenAt)}</td>
                  <td><span className={`badge ${device.revokedAt ? 'badge-failed' : 'badge-connected'}`}>{device.revokedAt ? 'Switched off' : 'Approved'}</span></td>
                  <td>{!device.revokedAt && <button type="button" className="link-button" onClick={() => revoke(device)}>Switch off</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
