import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatGrams, formatRupees, parseGramsToMg, parseOptionalRupees } from '../../money'
import { useRequestCode } from '../../useRequestCode'

const TYPE_NAMES = { add: 'Added', remove: 'Removed', return: 'Returned', adjust: 'Counted', sell: 'Sold', reversal: 'Reversal' }
const REVERSIBLE = ['add', 'remove', 'return', 'adjust', 'sell']

// Metal tracked only by weight (bulk metal, processed old metal). When metal leaves, its cost
// leaves at the pool's average cost per gram.
export default function PoolsPanel({ onChanged, reloadKey }) {
  const [pools, setPools] = useState(null)
  const [listError, setListError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [openId, setOpenId] = useState(null)

  useEffect(() => {
    let stillShown = true
    apiRequest('/api/stock/pools')
      .then((data) => { if (stillShown) { setPools(data.pools); setListError('') } })
      .catch((problem) => { if (stillShown) setListError(problem.message) })
    return () => { stillShown = false }
  }, [reloadNumber, reloadKey])

  const changed = () => { setReloadNumber((number) => number + 1); onChanged() }

  return (
    <>
      <NewPoolForm onCreated={(pool) => { changed(); setOpenId(pool.id) }} />
      <Notice kind="error">{listError}</Notice>
      <section className="card">
        <h2>Metal pools</h2>
        {!pools && !listError && <p className="muted">Loading...</p>}
        {pools && pools.length === 0 && <p className="muted">No pools yet. Add one above.</p>}
        {pools && pools.length > 0 && (
          <table>
            <thead>
              <tr><th>Name</th><th>Metal</th><th className="number-cell">Weight (g)</th><th className="number-cell">Cost</th><th className="number-cell">Average cost per gram</th><th /></tr>
            </thead>
            <tbody>
              {pools.map((pool) => (
                <tr key={pool.id}>
                  <td>{pool.name}</td>
                  <td>{pool.metalName} {pool.purity}</td>
                  <td className="number-cell">{formatGrams(pool.weightMg)}</td>
                  <td className="number-cell">Rs. {formatRupees(pool.costPaise)}</td>
                  <td className="number-cell">Rs. {formatRupees(pool.averageCostPerGramPaise)}</td>
                  <td><button type="button" className="link-button" onClick={() => setOpenId(pool.id)} aria-label={`Open ${pool.name}`}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {openId && <PoolDetail key={openId} id={openId} onChanged={changed} />}
    </>
  )
}

function NewPoolForm({ onCreated }) {
  const [purities, setPurities] = useState([])
  const [form, setForm] = useState({ name: '', choice: 'GOLD|22K', poolType: 'bulk' })
  const [error, setError] = useState('')

  useEffect(() => {
    let stillShown = true
    apiRequest('/api/rates/purities').then((data) => { if (stillShown) setPurities(data.purities) }).catch(() => {})
    return () => { stillShown = false }
  }, [])

  const update = (field) => (event) => setForm((old) => ({ ...old, [field]: event.target.value }))
  const choices = purities.length ? purities : [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }]

  async function create(event) {
    event.preventDefault()
    setError('')
    const [metalCode, purity] = form.choice.split('|')
    try {
      const result = await apiRequest('/api/stock/pools', { method: 'POST', body: { name: form.name, metalCode, purity, poolType: form.poolType } })
      setForm((old) => ({ ...old, name: '' }))
      onCreated(result.pool)
    } catch (problem) {
      setError(problem.message)
    }
  }

  return (
    <form className="card" onSubmit={create}>
      <h2>New metal pool</h2>
      <div className="fields-row">
        <Field label="Pool name" id="pool-name" value={form.name} onChange={update('name')} placeholder="Gold 22K bulk" autoComplete="off" required />
        <div className="field">
          <label htmlFor="pool-metal">Metal and purity</label>
          <select id="pool-metal" value={form.choice} onChange={update('choice')}>
            {choices.map((item) => <option key={`${item.metalCode}|${item.purity}`} value={`${item.metalCode}|${item.purity}`}>{item.metalName} {item.purity}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pool-type">Kind</label>
          <select id="pool-type" value={form.poolType} onChange={update('poolType')}>
            <option value="bulk">Bulk metal</option>
            <option value="old_metal">Old metal</option>
          </select>
        </div>
      </div>
      <Notice kind="error">{error}</Notice>
      <button type="submit" className="button">Create pool</button>
    </form>
  )
}

function PoolDetail({ id, onChanged }) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [form, setForm] = useState({ type: 'add', weight: '', cost: '', reason: '' })
  const [reverseOf, setReverseOf] = useState(null)
  const [reverseReason, setReverseReason] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  useEffect(() => {
    let stillShown = true
    apiRequest(`/api/stock/pools/${id}`)
      .then((answer) => { if (stillShown) { setData(answer); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  const update = (field) => (event) => {
    code.renew()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function send(path, body, doneMessage) {
    setError('')
    setBusy(true)
    try {
      await apiRequest(path, { method: 'POST', body })
      code.renew()
      setMessage(doneMessage)
      setReloadNumber((number) => number + 1)
      onChanged()
      return true
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 409) setReloadNumber((number) => number + 1)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function submitMove(event) {
    event.preventDefault()
    setMessage('')
    const weight = parseGramsToMg(form.weight)
    const cost = parseOptionalRupees(form.cost)
    if (weight === null || weight < 1) return setError('Enter the weight in grams, more than zero, with at most 3 decimals.')
    if (cost === null) return setError('Enter the cost in rupees with at most 2 decimals.')
    if (!form.reason.trim()) return setError('Enter a reason.')
    const withCost = form.type !== 'remove'
    const done = await send(`/api/stock/pools/${id}/movements`, {
      idempotencyKey: code.current(),
      expectedVersion: data.pool.version,
      type: form.type,
      weightMg: weight,
      ...(withCost && cost > 0 ? { costPaise: cost } : {}),
      reason: form.reason.trim(),
    }, 'Saved.')
    if (done) setForm((old) => ({ ...old, weight: '', cost: '', reason: '' }))
  }

  async function submitReverse(event) {
    event.preventDefault()
    setMessage('')
    if (!reverseReason.trim()) return setError('Enter a reason.')
    const done = await send(`/api/stock/movements/${reverseOf}/reverse`, { idempotencyKey: crypto.randomUUID(), expectedVersion: data.pool.version, reason: reverseReason.trim() }, 'The change was reversed.')
    if (done) { setReverseOf(null); setReverseReason('') }
  }

  if (loadError) return <Notice kind="error">{loadError}</Notice>
  if (!data) return <p className="muted">Loading...</p>
  const { pool, movements } = data

  return (
    <>
      <form className="card" onSubmit={submitMove}>
        <h2>{pool.name}: {formatGrams(pool.weightMg)} g, cost Rs. {formatRupees(pool.costPaise)}</h2>
        <div className="fields-row fields-row-4">
          <div className="field">
            <label htmlFor="move-type">Change</label>
            <select id="move-type" value={form.type} onChange={update('type')}>
              <option value="add">Add metal</option>
              <option value="remove">Remove metal</option>
              <option value="return">Metal returned</option>
            </select>
          </div>
          <Field label="Weight (g)" id="move-weight" value={form.weight} onChange={update('weight')} inputMode="decimal" autoComplete="off" />
          {form.type !== 'remove' && <Field label="Cost of this metal (Rs.)" id="move-cost" value={form.cost} onChange={update('cost')} inputMode="decimal" autoComplete="off" hint="Optional." />}
          <Field label="Reason" id="move-reason" value={form.reason} onChange={update('reason')} autoComplete="off" />
        </div>
        <Notice kind="success">{message}</Notice>
        <Notice kind="error">{error}</Notice>
        <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Save change'}</button>
      </form>

      {reverseOf && (
        <form className="card" onSubmit={submitReverse}>
          <h2>Reverse a stock change</h2>
          <Field label="Reason for the reversal" id="reverse-reason" value={reverseReason} onChange={(event) => setReverseReason(event.target.value)} autoComplete="off" hint="The original row stays in the history; an opposite row is added." />
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>Reverse</button>
            <button type="button" className="link-button" onClick={() => setReverseOf(null)}>Cancel</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>History of {pool.name}</h2>
        <table>
          <thead>
            <tr><th>When</th><th>Change</th><th className="number-cell">Weight (g)</th><th className="number-cell">Cost</th><th>Reason</th><th>By</th><th /></tr>
          </thead>
          <tbody>
            {movements.map((movement) => (
              <tr key={movement.id}>
                <td>{new Date(movement.createdAt).toLocaleString()}</td>
                <td>{TYPE_NAMES[movement.type] || movement.type}{movement.reversedByMovementId && <span className="badge badge-checking">Reversed</span>}</td>
                <td className="number-cell">{movement.weightChangeMg > 0 ? '+' : ''}{formatGrams(movement.weightChangeMg)}</td>
                <td className="number-cell">{movement.costChangePaise < 0 ? '-' : ''}Rs. {formatRupees(Math.abs(movement.costChangePaise))}</td>
                <td>{movement.reason || ''}</td>
                <td>{movement.createdBy || '-'}</td>
                <td>
                  {REVERSIBLE.includes(movement.type) && !movement.reversedByMovementId && movement.referenceType !== 'invoice' && (
                    <button type="button" className="link-button" onClick={() => { setReverseOf(movement.id); setError(''); setMessage('') }} aria-label={`Reverse ${TYPE_NAMES[movement.type].toLowerCase()} of ${formatGrams(Math.abs(movement.weightChangeMg))} g`}>Reverse</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
