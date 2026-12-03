import { useEffect, useState } from 'react'
import Notice from '../components/Notice'
import PairComputerForm from '../components/PairComputerForm'
import InvoiceBuilder from '../components/billing/InvoiceBuilder'
import InvoiceDetail from '../components/billing/InvoiceDetail'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'
import { formatDate, formatRupees } from '../money'

const STATUS_CLASS = { issued: 'badge-connected', cancelled: 'badge-failed' }

// Invoices are made and cancelled on an approved shop computer only. "draft" carries an estimate
// that was turned into an invoice from the Estimates page.
export default function InvoicesPage({ draft, onDraftUsed }) {
  const { computerApproved } = useAuth()
  if (!computerApproved) return <PairComputerForm />
  return <InvoicesWork draft={draft} onDraftUsed={onDraftUsed} />
}

function InvoicesWork({ draft, onDraftUsed }) {
  const [view, setView] = useState(draft ? { name: 'new', initial: draft } : { name: 'list' })
  const [filters, setFilters] = useState({ search: '', status: '' })
  const [invoices, setInvoices] = useState(null)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => { if (draft) onDraftUsed() }, [draft, onDraftUsed])

  useEffect(() => {
    if (view.name !== 'list') return undefined
    let stillShown = true
    const query = new URLSearchParams({ limit: '100' })
    if (filters.search.trim()) query.set('search', filters.search.trim())
    if (filters.status) query.set('status', filters.status)
    apiRequest(`/api/invoices?${query}`)
      .then((data) => { if (stillShown) { setInvoices(data.invoices); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [view.name, filters, reloadKey])

  const changed = () => setReloadKey((key) => key + 1)

  if (view.name === 'new') {
    return (
      <InvoiceBuilder
        mode="invoice"
        initial={view.initial}
        onCancel={() => setView({ name: 'list' })}
        onDone={(result) => { changed(); setView({ name: 'detail', id: result.invoice.id }) }}
      />
    )
  }
  if (view.name === 'detail') return <InvoiceDetail key={view.id} id={view.id} onBack={() => setView({ name: 'list' })} onChanged={changed} />

  const update = (field) => (event) => setFilters((old) => ({ ...old, [field]: event.target.value }))
  return (
    <>
      <h1>Invoices</h1>
      <p className="muted">An issued invoice never changes. To fix a mistake, cancel it (with a reason) and issue a new one. Invoice numbers restart each April.</p>
      <div className="row-actions"><button type="button" className="button" onClick={() => setView({ name: 'new' })}>New invoice</button></div>
      <section className="card">
        <h2>All invoices</h2>
        <div className="fields-row">
          <div className="field">
            <label htmlFor="invoice-search">Search by number or customer</label>
            <input id="invoice-search" value={filters.search} onChange={update('search')} autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="invoice-status">Status</label>
            <select id="invoice-status" value={filters.status} onChange={update('status')}>
              <option value="">All</option>
              <option value="issued">Issued</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>
        <Notice kind="error">{error}</Notice>
        {!invoices && !error && <p className="muted">Loading...</p>}
        {invoices && invoices.length === 0 && <p className="muted">No invoices yet.</p>}
        {invoices && invoices.length > 0 && (
          <table>
            <thead><tr><th>Number</th><th>Date</th><th>Customer</th><th>Status</th><th className="number-cell">Total</th><th className="number-cell">Balance due</th><th /></tr></thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{invoice.number}</td>
                  <td>{formatDate(invoice.date)}</td>
                  <td>{invoice.customerName}</td>
                  <td><span className={`badge ${STATUS_CLASS[invoice.status]}`}>{invoice.status}</span></td>
                  <td className="number-cell">Rs. {formatRupees(invoice.totalPaise)}</td>
                  <td className="number-cell">{invoice.status === 'issued' ? `Rs. ${formatRupees(invoice.balancePaise)}` : '-'}</td>
                  <td><button type="button" className="link-button" onClick={() => setView({ name: 'detail', id: invoice.id })} aria-label={`Open ${invoice.number}`}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
