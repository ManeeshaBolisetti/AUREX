import { useCallback, useState } from 'react'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/useAuth'
import LoginPage from './pages/LoginPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import DashboardPage from './pages/DashboardPage'
import StaffPage from './pages/StaffPage'
import ComputersPage from './pages/ComputersPage'
import RatesPage from './pages/RatesPage'
import StockPage from './pages/StockPage'
import CustomersPage from './pages/CustomersPage'
import EstimatesPage from './pages/EstimatesPage'
import InvoicesPage from './pages/InvoicesPage'
import PaymentsPage from './pages/PaymentsPage'
import OldGoldPage from './pages/OldGoldPage'
import OrdersPage from './pages/OrdersPage'
import ReportsPage from './pages/ReportsPage'
import BackupsPage from './pages/BackupsPage'
import AuditPage from './pages/AuditPage'
import BackupBanner from './components/BackupBanner'

// The pages in the main menu.
const pages = ['Dashboard', 'Rates', 'Stock', 'Customers', 'Estimates', 'Invoices', 'Orders', 'Payments', 'Old gold', 'Reports', 'Backups', 'Audit history', 'Staff', 'Computers']

// Everything a signed-in person sees. It only exists while someone is signed in, so each new
// sign-in starts on the Dashboard and never shows the previous person's page.
function Workspace() {
  const { user, logout, computerApproved } = useAuth()
  const [page, setPage] = useState('Dashboard')
  // An estimate that was turned into an invoice waits here until the Invoices page picks it up.
  const [invoiceDraft, setInvoiceDraft] = useState(null)
  const clearDraft = useCallback(() => setInvoiceDraft(null), [])
  const makeInvoice = useCallback((draft) => { setInvoiceDraft(draft); setPage('Invoices') }, [])

  return (
    <div className="layout">
      <aside>
        <div className="brand">
          <span className="brand-mark">A</span>
          <span>AUREX</span>
        </div>
        <div className="tagline">SHOP MANAGER</div>
        <nav aria-label="Main menu">
          {pages.map((name) => (
            <button key={name} type="button" className={name === page ? 'nav-item active' : 'nav-item'} onClick={() => setPage(name)}>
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
        {computerApproved && page !== 'Backups' && <BackupBanner onOpen={() => setPage('Backups')} />}
        {page === 'Dashboard' && <DashboardPage />}
        {page === 'Rates' && <RatesPage />}
        {page === 'Stock' && <StockPage />}
        {page === 'Customers' && <CustomersPage />}
        {page === 'Estimates' && <EstimatesPage onMakeInvoice={makeInvoice} />}
        {page === 'Invoices' && <InvoicesPage draft={invoiceDraft} onDraftUsed={clearDraft} />}
        {page === 'Orders' && <OrdersPage onMakeInvoice={makeInvoice} />}
        {page === 'Payments' && <PaymentsPage />}
        {page === 'Old gold' && <OldGoldPage />}
        {page === 'Reports' && <ReportsPage />}
        {page === 'Backups' && <BackupsPage />}
        {page === 'Audit history' && <AuditPage />}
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
