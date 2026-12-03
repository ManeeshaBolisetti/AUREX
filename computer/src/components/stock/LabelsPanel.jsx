import { useEffect, useState } from 'react'
import Barcode from '../Barcode'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatGrams } from '../../money'

// Barcode labels to print on label sheets with a normal printer. The barcode holds the item code
// only; the price is never on the label.
export default function LabelsPanel({ preselectId }) {
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState(() => new Set(preselectId ? [preselectId] : []))

  useEffect(() => {
    let stillShown = true
    apiRequest('/api/items?status=available&limit=500')
      .then((data) => { if (stillShown) setItems(data.items) })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [])

  function toggle(id) {
    setChosen((old) => {
      const next = new Set(old)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selected = (items || []).filter((item) => chosen.has(item.id))

  return (
    <>
      <section className="card no-print">
        <h2>Barcode labels</h2>
        <p className="muted">Tick the items to print, then click Print. Use label sheets in your normal printer.</p>
        <Notice kind="error">{error}</Notice>
        {!items && !error && <p className="muted">Loading...</p>}
        {items && items.length === 0 && <p className="muted">There are no items in stock.</p>}
        {items && items.length > 0 && (
          <>
            <div className="row-actions">
              <button type="button" className="link-button" onClick={() => setChosen(new Set(items.map((item) => item.id)))}>Tick all</button>
              <button type="button" className="link-button" onClick={() => setChosen(new Set())}>Untick all</button>
              <button type="button" className="button" disabled={selected.length === 0} onClick={() => window.print()}>Print {selected.length} label{selected.length === 1 ? '' : 's'}</button>
            </div>
            <table>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td><input type="checkbox" checked={chosen.has(item.id)} onChange={() => toggle(item.id)} aria-label={`Print label for ${item.code}`} /></td>
                    <td>{item.code}</td>
                    <td>{item.name}</td>
                    <td>{item.metalName} {item.purity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      {selected.length > 0 && (
        <div className="label-sheet" aria-label="Labels to print">
          {selected.map((item) => (
            <div key={item.id} className="label">
              <Barcode value={item.code} />
              <div className="label-code">{item.code}</div>
              <div className="label-text">{item.name}</div>
              <div className="label-text">{item.metalName} {item.purity} | {formatGrams(item.netWeightMg)} g</div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
