import { useEffect, useState } from 'react'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'

// Chooses the customer for an invoice or estimate by name or mobile number.
export default function CustomerPicker({ value, onChange, required }) {
  const [search, setSearch] = useState('')
  const [results, setResults] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    if (value || search.trim().length < 2) return undefined
    let stillShown = true
    apiRequest(`/api/customers?limit=8&search=${encodeURIComponent(search.trim())}`)
      .then((data) => { if (stillShown) { setResults(data.customers); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [search, value])

  if (value) {
    return (
      <div className="field">
        <label>Customer</label>
        <p className="picked">
          <strong>{value.name}</strong>{value.mobile ? ` (${value.mobile})` : ''}{' '}
          <button type="button" className="link-button" onClick={() => { onChange(null); setSearch('') }}>Change</button>
        </p>
      </div>
    )
  }
  return (
    <div className="field">
      <label htmlFor="customer-pick">Customer{required ? '' : ' (optional)'}</label>
      <input id="customer-pick" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Type a name or mobile number" autoComplete="off" />
      <Notice kind="error">{error}</Notice>
      {search.trim().length >= 2 && results.length === 0 && !error && <p className="hint">No customer found. Add the customer on the Customers page first.</p>}
      <ul className="pick-list">
        {results.map((customer) => (
          <li key={customer.id}>
            <button type="button" className="link-button" onClick={() => { onChange(customer); setResults([]) }}>
              {customer.name}{customer.mobile ? ` (${customer.mobile})` : ''}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
