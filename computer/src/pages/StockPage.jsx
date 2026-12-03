import { useEffect, useState } from 'react'
import Notice from '../components/Notice'
import AddItemForm from '../components/stock/AddItemForm'
import ItemDetail from '../components/stock/ItemDetail'
import ItemsPanel from '../components/stock/ItemsPanel'
import LabelsPanel from '../components/stock/LabelsPanel'
import PoolsPanel from '../components/stock/PoolsPanel'
import { apiRequest } from '../api/client'
import { formatGrams, formatRupees } from '../money'

const TABS = ['Items', 'Add item', 'Metal pools', 'Labels']

// Stock: individually tracked pieces and weighed metal pools, their history and barcode labels.
export default function StockPage() {
  const [tab, setTab] = useState('Items')
  const [itemId, setItemId] = useState(null)
  const [labelId, setLabelId] = useState(null)
  const [created, setCreated] = useState(null)
  const [summary, setSummary] = useState(null)
  const [summaryError, setSummaryError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let stillShown = true
    apiRequest('/api/stock/summary')
      .then((data) => { if (stillShown) { setSummary(data); setSummaryError('') } })
      .catch((problem) => { if (stillShown) setSummaryError(problem.message) })
    return () => { stillShown = false }
  }, [reloadKey])

  const changed = () => setReloadKey((key) => key + 1)

  function goTo(name) {
    setTab(name)
    setItemId(null)
    setCreated(null)
  }

  return (
    <>
      <h1>Stock</h1>
      <p className="muted">Pieces of jewellery are tracked one by one. Bulk and old metal are tracked by weight in pools. Every change is kept in the history; a mistake is fixed by a reversal, never by deleting.</p>

      <section className="card">
        <h2>In stock now</h2>
        <Notice kind="error">{summaryError}</Notice>
        {summary && summary.items.length + summary.pools.length === 0 && <p className="muted">Nothing is in stock yet.</p>}
        {summary && summary.items.length + summary.pools.length > 0 && (
          <table>
            <thead><tr><th>Metal</th><th className="number-cell">Pieces</th><th className="number-cell">Piece weight (g)</th><th className="number-cell">Pool weight (g)</th><th className="number-cell">Cost of stock</th></tr></thead>
            <tbody>
              {mergeSummary(summary).map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td className="number-cell">{row.pieces}</td>
                  <td className="number-cell">{formatGrams(row.pieceWeightMg)}</td>
                  <td className="number-cell">{formatGrams(row.poolWeightMg)}</td>
                  <td className="number-cell">Rs. {formatRupees(row.costPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <nav className="tabs" aria-label="Stock sections">
        {TABS.map((name) => (
          <button key={name} type="button" className={name === tab ? 'tab active' : 'tab'} onClick={() => goTo(name)}>{name}</button>
        ))}
      </nav>

      {tab === 'Items' && !itemId && <ItemsPanel onOpen={setItemId} reloadKey={reloadKey} />}
      {tab === 'Items' && itemId && (
        <ItemDetail
          key={itemId}
          id={itemId}
          onBack={() => setItemId(null)}
          onChanged={changed}
          onPrintLabel={(id) => { setLabelId(id); setTab('Labels') }}
        />
      )}
      {tab === 'Add item' && (
        <>
          {created && (
            <Notice kind="success">
              Saved {created.name} with code {created.code}.{' '}
              <button type="button" className="link-button" onClick={() => { setItemId(created.id); setTab('Items'); setCreated(null) }}>Open it to add a photo</button>
            </Notice>
          )}
          <AddItemForm onCreated={(item) => { setCreated(item); changed() }} />
        </>
      )}
      {tab === 'Metal pools' && <PoolsPanel onChanged={changed} reloadKey={reloadKey} />}
      {tab === 'Labels' && <LabelsPanel key={labelId || 'none'} preselectId={labelId} />}
    </>
  )
}

// One row per metal and purity, with pieces and pools side by side.
function mergeSummary(summary) {
  const rows = new Map()
  const rowFor = (entry) => {
    const key = `${entry.metalCode}|${entry.purity}`
    if (!rows.has(key)) rows.set(key, { key, label: `${entry.metalName} ${entry.purity}`, pieces: 0, pieceWeightMg: 0, poolWeightMg: 0, costPaise: 0 })
    return rows.get(key)
  }
  for (const entry of summary.items) {
    const row = rowFor(entry)
    row.pieces += entry.pieces
    row.pieceWeightMg += entry.netWeightMg
    row.costPaise += entry.costPaise
  }
  for (const entry of summary.pools) {
    const row = rowFor(entry)
    row.poolWeightMg += entry.weightMg
    row.costPaise += entry.costPaise
  }
  return [...rows.values()]
}
