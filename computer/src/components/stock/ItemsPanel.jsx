import { useEffect, useState } from 'react'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatGrams, formatRupees } from '../../money'
import { statusBadge } from './status'

// The list of pieces with a search box and filters. "reloadKey" changes when stock changed
// elsewhere, so the list refreshes.
export default function ItemsPanel({ onOpen, reloadKey }) {
  const [filters, setFilters] = useState({ search: '', status: 'available', metalCode: '' })
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let stillShown = true
    const query = new URLSearchParams({ limit: '200' })
    for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
    apiRequest(`/api/items?${query}`)
      .then((data) => { if (stillShown) { setItems(data.items); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [filters, reloadKey])

  const update = (field) => (event) => setFilters((old) => ({ ...old, [field]: event.target.value }))

  return (
    <section className="card">
      <h2>Items</h2>
      <div className="fields-row">
        <div className="field">
          <label htmlFor="item-search">Search by name or code</label>
          <input id="item-search" value={filters.search} onChange={update('search')} placeholder="ring or GLD-000001" autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="item-status">Status</label>
          <select id="item-status" value={filters.status} onChange={update('status')}>
            <option value="available">In stock</option>
            <option value="sold">Sold</option>
            <option value="removed">Removed</option>
            <option value="">All</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="item-metal">Metal</label>
          <select id="item-metal" value={filters.metalCode} onChange={update('metalCode')}>
            <option value="">Gold and silver</option>
            <option value="GOLD">Gold</option>
            <option value="SILVER">Silver</option>
          </select>
        </div>
      </div>
      <Notice kind="error">{error}</Notice>
      {!items && !error && <p className="muted">Loading...</p>}
      {items && items.length === 0 && <p className="muted">No items match.</p>}
      {items && items.length > 0 && (
        <table>
          <thead>
            <tr><th>Code</th><th>Name</th><th>Category</th><th>Metal</th><th className="number-cell">Net weight (g)</th><th className="number-cell">Cost</th><th>Status</th><th /></tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.code}</td>
                <td>{item.name}</td>
                <td>{item.category}</td>
                <td>{item.metalName} {item.purity}</td>
                <td className="number-cell">{formatGrams(item.netWeightMg)}</td>
                <td className="number-cell">Rs. {formatRupees(item.purchaseCostPaise)}</td>
                <td><span className={`badge ${statusBadge[item.status]}`}>{item.status}</span></td>
                <td><button type="button" className="link-button" onClick={() => onOpen(item.id)} aria-label={`Open ${item.code}`}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
