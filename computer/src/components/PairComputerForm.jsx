import { useState } from 'react'
import Field from './Field'
import Notice from './Notice'
import { useAuth } from '../auth/useAuth'

// Lets a person approve the computer they are using with a one-time code made on an approved computer.
export default function PairComputerForm() {
  const { pairComputer } = useAuth()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await pairComputer(code, name)
    } catch (problem) {
      setError(problem.message)
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Approve this computer</h2>
      <p className="muted">
        This computer is not approved, so it cannot do orders, invoices, payments or staff changes. On an
        approved computer, open <strong>Computers</strong> and create a code, then enter it here. On the shop PC itself you
        can get a code by running <code>npm.cmd run device:code -- yourusername</code>.
      </p>
      <Field label="Code" id="pairing-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="K7P2-9XQM" autoComplete="off" required />
      <Field label="Name for this computer" id="computer-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Shop laptop" maxLength={60} />
      <Notice kind="error">{error}</Notice>
      <button type="submit" className="button" disabled={busy}>{busy ? 'Approving...' : 'Approve this computer'}</button>
    </form>
  )
}
