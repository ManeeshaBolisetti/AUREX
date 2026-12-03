import { useEffect, useState } from 'react'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatDate, formatRupees } from '../../money'

// The list of customers with a search box (name or mobile number).
export default function CustomersPanel({ onOpen, reloadKey }) {
  const [search, setSearch] = useState('')
  const [showOff, setShowOff] = useState(false)
  const [customers, setCustomers] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let stillShown = true
    const query = new URLSearchParams({ limit: '100' })
    if (search.trim()) query.set('search', search.trim())
    if (showOff) query.set('includeInactive', 'true')
    apiRequest(`/api/customers?${query}`)
      .then((data) => { if (stillShown) { setCustomers(data.customers); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [search, showOff, reloadKey])

  return (
    <section className="card">
      <h2>Customers</h2>
      <div className="field">
        <label htmlFor="customer-search">Search by name or mobile number</label>
        <input id="customer-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Asha or 98765" autoComplete="off" />
      </div>
      <p>
        <label><input type="checkbox" checked={showOff} onChange={(event) => setShowOff(event.target.checked)} /> Show switched-off customers</label>
      </p>
      <Notice kind="error">{error}</Notice>
      {!customers && !error && <p className="muted">Loading...</p>}
      {customers && customers.length === 0 && <p className="muted">{search.trim() ? 'No customer matches.' : 'No customers yet. Add the first one above.'}</p>}
      {customers && customers.length > 0 && (
        <table>
          <thead><tr><th>Name</th><th>Mobile</th><th>Registered</th><th className="number-cell">Still to pay</th><th /></tr></thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id}>
                <td>{customer.name}{!customer.isActive && <span className="badge badge-failed">Switched off</span>}</td>
                <td>{customer.mobile || '-'}</td>
                <td>{formatDate(customer.registeredOn)}</td>
                <td className="number-cell">{customer.outstandingPaise > 0 ? `Rs. ${formatRupees(customer.outstandingPaise)}` : '-'}</td>
                <td><button type="button" className="link-button" onClick={() => onOpen(customer.id)} aria-label={`Open ${customer.name}`}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
