import { useEffect, useState } from 'react'
import Field from '../components/Field'
import Notice from '../components/Notice'
import PairComputerForm from '../components/PairComputerForm'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'

const formatTime = (iso) => (iso ? new Date(iso).toLocaleString() : 'Never')

export default function StaffPage() {
  const { computerApproved, user } = useAuth()
  const [people, setPeople] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)

  const [form, setForm] = useState({ username: '', displayName: '', password: '' })
  const [formError, setFormError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const [resetting, setResetting] = useState(null)
  const [newPassword, setNewPassword] = useState('')
  const [rowError, setRowError] = useState('')

  useEffect(() => {
    if (!computerApproved) return undefined
    let stillShown = true
    apiRequest('/api/users')
      .then((data) => { if (stillShown) { setPeople(data.users); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [computerApproved, reloadNumber])

  if (!computerApproved) return <PairComputerForm />

  const reload = () => setReloadNumber((number) => number + 1)
  const update = (field) => (event) => setForm((old) => ({ ...old, [field]: event.target.value }))

  async function addPerson(event) {
    event.preventDefault()
    setFormError('')
    setMessage('')
    setBusy(true)
    try {
      const result = await apiRequest('/api/users', { method: 'POST', body: form })
      setMessage(`${result.user.displayName} was added. They must choose their own password the first time they sign in.`)
      setForm({ username: '', displayName: '', password: '' })
      reload()
    } catch (problem) {
      setFormError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  async function savePassword(person) {
    setRowError('')
    setMessage('')
    try {
      await apiRequest(`/api/users/${person.id}/reset-password`, { method: 'POST', body: { newPassword } })
      setMessage(`${person.displayName} was signed out everywhere and must choose a new password at the next sign-in.`)
      setResetting(null)
      setNewPassword('')
      reload()
    } catch (problem) {
      setRowError(problem.message)
    }
  }

  async function setActive(person, active) {
    setRowError('')
    setMessage('')
    try {
      await apiRequest(`/api/users/${person.id}/${active ? 'activate' : 'deactivate'}`, { method: 'POST' })
      setMessage(`${person.displayName} was ${active ? 'switched on' : 'switched off and signed out everywhere'}.`)
      reload()
    } catch (problem) {
      setRowError(problem.message)
    }
  }

  return (
    <>
      <h1>Staff</h1>
      <p className="muted">Everyone has their own sign-in, so every change is recorded under the right name.</p>

      <form className="card" onSubmit={addPerson}>
        <h2>Add a person</h2>
        <div className="fields-row">
          <Field label="Username" id="new-username" value={form.username} onChange={update('username')} hint="3 to 30 letters, numbers, dot, dash or underscore." autoComplete="off" required />
          <Field label="Full name" id="new-display-name" value={form.displayName} onChange={update('displayName')} autoComplete="off" required />
          <Field label="Temporary password" id="new-password-staff" type="password" value={form.password} onChange={update('password')} hint="At least 8 characters. They change it at first sign-in." autoComplete="new-password" required />
        </div>
        <Notice kind="error">{formError}</Notice>
        <button type="submit" className="button" disabled={busy}>{busy ? 'Adding...' : 'Add person'}</button>
      </form>

      <Notice kind="success">{message}</Notice>
      <Notice kind="error">{rowError || loadError}</Notice>

      <section className="card">
        <h2>People</h2>
        {!people && !loadError && <p className="muted">Loading...</p>}
        {people && (
          <table>
            <thead>
              <tr><th>Name</th><th>Username</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id}>
                  <td>{person.displayName}{person.id === user.id ? ' (you)' : ''}</td>
                  <td>{person.username}</td>
                  <td>
                    <span className={`badge ${person.isActive ? 'badge-connected' : 'badge-failed'}`}>{person.isActive ? 'Active' : 'Switched off'}</span>
                    {person.mustChangePassword && <span className="badge badge-checking">Must change password</span>}
                  </td>
                  <td>{formatTime(person.lastLoginAt)}</td>
                  <td>
                    {person.id !== user.id && resetting !== person.id && (
                      <div className="row-actions">
                        <button type="button" className="link-button" onClick={() => { setResetting(person.id); setNewPassword(''); setRowError('') }}>Reset password</button>
                        <button type="button" className="link-button" onClick={() => setActive(person, !person.isActive)}>
                          {person.isActive ? 'Switch off' : 'Switch on'}
                        </button>
                      </div>
                    )}
                    {resetting === person.id && (
                      <div className="row-actions">
                        <input aria-label={`New temporary password for ${person.displayName}`} type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" />
                        <button type="button" className="link-button" onClick={() => savePassword(person)}>Save</button>
                        <button type="button" className="link-button" onClick={() => setResetting(null)}>Cancel</button>
                      </div>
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
