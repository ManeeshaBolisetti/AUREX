import { useState } from 'react'
import Field from '../components/Field'
import Notice from '../components/Notice'
import { useAuth } from '../auth/useAuth'

export default function LoginPage() {
  const { login, notice } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await login(username, password)
    } catch (problem) {
      setError(problem.message)
      setPassword('')
      setBusy(false)
    }
  }

  return (
    <div className="login-screen">
      <form className="card login-card" onSubmit={submit}>
        <div className="brand">
          <span className="brand-mark">A</span>
          <span>AUREX</span>
        </div>
        <h1>Sign in</h1>
        <Notice kind="info">{notice}</Notice>
        <Field label="Username" id="username" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoFocus required />
        <Field label="Password" id="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required />
        <Notice kind="error">{error}</Notice>
        <button type="submit" className="button wide" disabled={busy}>
          {busy ? 'Signing in...' : 'Sign in'}
        </button>
        <p className="hint">Forgot your password? Ask a colleague to reset it on the Staff page.</p>
      </form>
    </div>
  )
}
