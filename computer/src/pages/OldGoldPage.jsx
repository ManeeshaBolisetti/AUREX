import { useEffect, useState } from 'react'
import Notice from '../components/Notice'
import PairComputerForm from '../components/PairComputerForm'
import OldGoldDetail from '../components/oldgold/OldGoldDetail'
import OldGoldForm from '../components/oldgold/OldGoldForm'
import { KIND_NAMES, STATUS_CLASS } from '../components/oldgold/describe'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'
import { formatDate, formatGrams, formatRupees } from '../money'

const TABS = ['Record old gold', 'All records', 'Held now']

// Old gold from customers: recorded, tested, valued and then processed. It is kept apart from
// new stock, in its own ledger. Only an approved shop computer can use this page.
export default function OldGoldPage() {
  const { computerApproved } = useAuth()
  if (!computerApproved) return <PairComputerForm />
  return <OldGoldWork />
}

function OldGoldWork() {
  const [tab, setTab] = useState('All records')
  const [openId, setOpenId] = useState(null)
  const [status, setStatus] = useState('')
  const [records, setRecords] = useState(null)
  const [holdings, setHoldings] = useState(null)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (openId) return undefined
    let stillShown = true
    const request = tab === 'Held now'
      ? apiRequest('/api/old-gold/holdings').then((data) => { if (stillShown) setHoldings(data.holdings) })
      : tab === 'All records'
        ? apiRequest(`/api/old-gold?limit=100${status ? `&status=${status}` : ''}`).then((data) => { if (stillShown) setRecords(data.exchanges) })
        : Promise.resolve()
    request.then(() => { if (stillShown) setError('') }).catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [tab, status, openId, reloadKey])

  const changed = () => setReloadKey((key) => key + 1)
  if (openId) return <OldGoldDetail key={openId} id={openId} onBack={() => setOpenId(null)} onChanged={changed} />

  return (
    <>
      <h1>Old gold</h1>
      <p className="muted">Old gold is not new stock. It is recorded here with its test and value, and leaves this ledger only when it is melted into stock or sold to a refiner.</p>
      <nav className="tabs" aria-label="Old gold sections">
        {TABS.map((name) => <button key={name} type="button" className={name === tab ? 'tab active' : 'tab'} onClick={() => setTab(name)}>{name}</button>)}
      </nav>
      <Notice kind="error">{error}</Notice>

      {tab === 'Record old gold' && <OldGoldForm onSaved={(exchange) => { changed(); setOpenId(exchange.id) }} />}

      {tab === 'All records' && (
        <section className="card">
          <h2>All old gold records</h2>
          <div className="field">
            <label htmlFor="old-gold-status">Show</label>
            <select id="old-gold-status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">Everything</option>
              <option value="received">Received (not tested)</option>
              <option value="tested">Tested</option>
              <option value="processed">Processed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          {!records && !error && <p className="muted">Loading...</p>}
          {records && records.length === 0 && <p className="muted">No old gold records.</p>}
          {records && records.length > 0 && (
            <table>
              <thead><tr><th>Date</th><th>Customer</th><th>What</th><th>Metal</th><th className="number-cell">Net (g)</th><th className="number-cell">Final value</th><th>Status</th><th /></tr></thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>{formatDate(record.date)}</td>
                    <td>{record.customerName}</td>
                    <td>{KIND_NAMES[record.kind]}{record.invoiceNumber ? ` (${record.invoiceNumber})` : ''}</td>
                    <td>{record.metal} {record.effectivePurity}</td>
                    <td className="number-cell">{formatGrams(record.netWeightMg)}</td>
                    <td className="number-cell">Rs. {formatRupees(record.finalValuePaise)}</td>
                    <td><span className={`badge ${STATUS_CLASS[record.status]}`}>{record.status}</span></td>
                    <td><button type="button" className="link-button" onClick={() => setOpenId(record.id)} aria-label={`Open old gold of ${record.customerName} on ${formatDate(record.date)}`}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === 'Held now' && (
        <section className="card">
          <h2>Old gold held now</h2>
          <p className="muted">Received and not yet processed, by metal and (tested) purity.</p>
          {!holdings && !error && <p className="muted">Loading...</p>}
          {holdings && holdings.length === 0 && <p className="muted">No old gold is being held.</p>}
          {holdings && holdings.length > 0 && (
            <table>
              <thead><tr><th>Metal</th><th className="number-cell">Records</th><th className="number-cell">Weight (g)</th></tr></thead>
              <tbody>
                {holdings.map((holding) => (
                  <tr key={`${holding.metalCode}-${holding.purity}`}><td>{holding.metal} {holding.purity}</td><td className="number-cell">{holding.records}</td><td className="number-cell">{formatGrams(holding.weightMg)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  )
}
