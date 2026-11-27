import { useState } from 'react'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/useAuth'
import LoginPage from './pages/LoginPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import DashboardPage from './pages/DashboardPage'
import StaffPage from './pages/StaffPage'
import ComputersPage from './pages/ComputersPage'

// Pages that work now, and pages planned for later phases (shown but switched off).
const livePages = ['Dashboard', 'Staff', 'Computers']
const laterPages = ['Stock', 'Orders', 'Estimates', 'Invoices', 'Customers', 'Payments', 'Reports']

// Everything a signed-in person sees. It only exists while someone is signed in, so each new
// sign-in starts on the Dashboard and never shows the previous person's page.
function Workspace() {
  const { user, logout } = useAuth()
  const [page, setPage] = useState('Dashboard')

  return (
    <div className="layout">
      <aside>
        <div className="brand">
          <span className="brand-mark">A</span>
          <span>AUREX</span>
        </div>
        <div className="tagline">SHOP MANAGER</div>
        <nav aria-label="Main menu">
          {livePages.map((name) => (
            <button key={name} type="button" className={name === page ? 'nav-item active' : 'nav-item'} onClick={() => setPage(name)}>
              {name}
            </button>
          ))}
          {laterPages.map((name) => (
            <button key={name} type="button" className="nav-item" disabled>
              {name}
            </button>
          ))}
        </nav>
        <div className="account">
          <div className="account-name">{user.displayName}</div>
          <button type="button" className="link-button" onClick={() => setPage('Account')}>Change password</button>
          <button type="button" className="link-button" onClick={logout}>Sign out</button>
        </div>
      </aside>

      <main>
        {page === 'Dashboard' && <DashboardPage />}
        {page === 'Staff' && <StaffPage />}
        {page === 'Computers' && <ComputersPage />}
        {page === 'Account' && (
          <>
            <h1>Account</h1>
            <p className="muted">Signed in as {user.displayName} ({user.username}).</p>
            <ChangePasswordPage />
          </>
        )}
      </main>
    </div>
  )
}

function Shell() {
  const { status, user, refresh } = useAuth()

  if (status === 'loading') return <p className="screen-message">Loading...</p>

  if (status === 'unreachable') {
    return (
      <div className="login-screen">
        <section className="card login-card">
          <h1>Cannot reach the shop computer</h1>
          <p className="muted">Check that the backend is running, then try again.</p>
          <button type="button" className="button" onClick={refresh}>Try again</button>
        </section>
      </div>
    )
  }

  if (status === 'signedOut') return <LoginPage />
  if (user.mustChangePassword) return <ChangePasswordPage forced />
  return <Workspace />
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  )
}
