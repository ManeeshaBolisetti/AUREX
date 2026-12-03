import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatGrams } from '../../money'
import { newLineKey } from './buildLines'

const newLine = (extra) => ({ key: newLineKey(), rateText: '', makingMethod: 'percentage', makingText: '', ...extra })

// The three ways to put a line on an invoice or estimate: a piece from stock (found by typing its
// code or part of its name), metal by weight from a pool, or a custom line (made to order).
// "onAdd" receives the new line. "forSale" is false for estimates, which may quote any item.
export default function AddLines({ onAdd, forSale, usedItemIds }) {
  const [mode, setMode] = useState('item')
  const [search, setSearch] = useState('')
  const [found, setFound] = useState([])
  const [pools, setPools] = useState([])
  const [purities, setPurities] = useState([])
  const [pool, setPool] = useState({ id: '', weight: '' })
  const [custom, setCustom] = useState({ description: '', choice: 'GOLD|22K', gross: '', stone: '' })
  const [error, setError] = useState('')

  useEffect(() => {
    let stillShown = true
    Promise.all([apiRequest('/api/stock/pools'), apiRequest('/api/rates/purities')])
      .then(([poolAnswer, purityAnswer]) => {
        if (!stillShown) return
        setPools(poolAnswer.pools)
        setPurities(purityAnswer.purities)
        setPool((old) => ({ ...old, id: old.id || (poolAnswer.pools[0] ? poolAnswer.pools[0].id : '') }))
      })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [])

  useEffect(() => {
    if (mode !== 'item' || search.trim().length < 1) return undefined
    let stillShown = true
    const status = forSale ? '&status=available' : ''
    apiRequest(`/api/items?limit=8&search=${encodeURIComponent(search.trim())}${status}`)
      .then((data) => { if (stillShown) setFound(data.items) })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [mode, search, forSale])

  const choices = purities.length ? purities : [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }]

  function addCustom(event) {
    event.preventDefault()
    setError('')
    const [metalCode, purity] = custom.choice.split('|')
    onAdd(newLine({ kind: 'custom', description: custom.description, metalCode, purity, grossText: custom.gross, stoneText: custom.stone }))
    setCustom((old) => ({ ...old, description: '', gross: '', stone: '' }))
  }

  function addPool(event) {
    event.preventDefault()
    const chosen = pools.find((entry) => entry.id === pool.id)
    if (!chosen) return setError('Choose a metal pool.')
    onAdd(newLine({ kind: 'pool', poolId: chosen.id, label: `${chosen.name} (${formatGrams(chosen.weightMg)} g in stock)`, weightText: pool.weight }))
    setPool((old) => ({ ...old, weight: '' }))
  }

  return (
    <section className="card">
      <h2>Add a line</h2>
      <nav className="tabs" aria-label="Kind of line">
        <button type="button" className={mode === 'item' ? 'tab active' : 'tab'} onClick={() => setMode('item')}>Piece from stock</button>
        <button type="button" className={mode === 'pool' ? 'tab active' : 'tab'} onClick={() => setMode('pool')}>Metal by weight</button>
        <button type="button" className={mode === 'custom' ? 'tab active' : 'tab'} onClick={() => setMode('custom')}>Custom line</button>
      </nav>
      <Notice kind="error">{error}</Notice>

      {mode === 'item' && (
        <>
          <div className="field">
            <label htmlFor="line-search">Item code or name</label>
            <input id="line-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="GLD-000001 or ring" autoComplete="off" />
          </div>
          {search.trim() && found.length === 0 && <p className="hint">No {forSale ? 'available ' : ''}item matches.</p>}
          <ul className="pick-list">
            {found.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="link-button"
                  disabled={usedItemIds.includes(item.id)}
                  onClick={() => { onAdd(newLine({ kind: 'item', itemId: item.id, label: `${item.code}  ${item.name}`, netWeightMg: item.netWeightMg, detail: `${item.metalName} ${item.purity}` })); setSearch(''); setFound([]) }}
                  aria-label={`Add ${item.code}`}
                >
                  {item.code} {item.name} | {item.metalName} {item.purity} | {formatGrams(item.netWeightMg)} g{usedItemIds.includes(item.id) ? ' (already added)' : ''}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {mode === 'pool' && (
        <form onSubmit={addPool}>
          <div className="fields-row">
            <div className="field">
              <label htmlFor="line-pool">Metal pool</label>
              <select id="line-pool" value={pool.id} onChange={(event) => setPool((old) => ({ ...old, id: event.target.value }))}>
                {pools.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} ({formatGrams(entry.weightMg)} g)</option>)}
              </select>
            </div>
            <Field label="Weight to sell (g)" id="line-pool-weight" value={pool.weight} onChange={(event) => setPool((old) => ({ ...old, weight: event.target.value }))} inputMode="decimal" autoComplete="off" />
          </div>
          {pools.length === 0 && <p className="hint">There are no metal pools. Create one on the Stock page.</p>}
          <button type="submit" className="button" disabled={pools.length === 0}>Add metal</button>
        </form>
      )}

      {mode === 'custom' && (
        <form onSubmit={addCustom}>
          <div className="fields-row fields-row-4">
            <Field label="Description" id="line-custom-description" value={custom.description} onChange={(event) => setCustom((old) => ({ ...old, description: event.target.value }))} autoComplete="off" required />
            <div className="field">
              <label htmlFor="line-custom-metal">Metal and purity</label>
              <select id="line-custom-metal" value={custom.choice} onChange={(event) => setCustom((old) => ({ ...old, choice: event.target.value }))}>
                {choices.map((item) => <option key={`${item.metalCode}|${item.purity}`} value={`${item.metalCode}|${item.purity}`}>{item.metalName} {item.purity}</option>)}
              </select>
            </div>
            <Field label="Gross weight (g)" id="line-custom-gross" value={custom.gross} onChange={(event) => setCustom((old) => ({ ...old, gross: event.target.value }))} inputMode="decimal" autoComplete="off" required />
            <Field label="Stone weight (g)" id="line-custom-stone" value={custom.stone} onChange={(event) => setCustom((old) => ({ ...old, stone: event.target.value }))} inputMode="decimal" autoComplete="off" />
          </div>
          <p className="hint">A custom line does not change stock (for example a made-to-order piece or a repair).</p>
          <button type="submit" className="button">Add line</button>
        </form>
      )}
    </section>
  )
}
