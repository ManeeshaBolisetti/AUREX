import { useState } from 'react'
import Field from '../components/Field'
import Notice from '../components/Notice'
import { useAuth } from '../auth/useAuth'

// "forced" is true when the person must choose a new password before doing anything else.
export default function ChangePasswordPage({ forced = false }) {
  const { changePassword } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setDone(false)
    if (next !== again) {
      setError('The two new passwords are not the same.')
      return
    }
    setBusy(true)
    try {
      await changePassword(current, next)
      setCurrent('')
      setNext('')
      setAgain('')
      setDone(true)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  const form = (
    <form className="card" onSubmit={submit}>
      <h2>{forced ? 'Choose your own password' : 'Change password'}</h2>
      {forced && <p className="muted">Your password was set by someone else. Choose a new one that only you know.</p>}
      <Field label="Current password" id="current-password" type="password" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" required />
      <Field label="New password" id="new-password" type="password" value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" hint="At least 8 characters." required />
      <Field label="New password again" id="new-password-again" type="password" value={again} onChange={(event) => setAgain(event.target.value)} autoComplete="new-password" required />
      <Notice kind="error">{error}</Notice>
      <Notice kind="success">{done ? 'Password changed. Your other sign-ins were ended.' : ''}</Notice>
      <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Change password'}</button>
    </form>
  )

  if (!forced) return <>{form}</>
  return <div className="login-screen">{form}</div>
}
