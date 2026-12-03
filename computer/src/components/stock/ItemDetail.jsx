import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatDate, formatGrams, formatRupees, parseGramsToMg, parseOptionalRupees } from '../../money'
import { useRequestCode } from '../../useRequestCode'
import { statusBadge } from './status'

const REVERSIBLE = ['add', 'remove', 'sell', 'return']
const TYPE_NAMES = { add: 'Added', remove: 'Removed', sell: 'Sold', return: 'Returned', adjust: 'Corrected', reversal: 'Reversal' }
const MAX_PHOTO_BYTES = 4 * 1024 * 1024

const gramsText = (mg) => formatGrams(mg)
const rupeesText = (paise) => formatRupees(paise).replace(/,/g, '')

// One piece: its details and photo, the stock actions (correct, remove, return, reverse a change,
// edit details) and its full history.
export default function ItemDetail({ id, onBack, onChanged, onPrintLabel }) {
  const [data, setData] = useState(null)
  const [categories, setCategories] = useState([])
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [photoUrl, setPhotoUrl] = useState('')
  const [action, setAction] = useState(null)
  const [form, setForm] = useState({})
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  useEffect(() => {
    let stillShown = true
    Promise.all([apiRequest(`/api/items/${id}`), apiRequest('/api/categories')])
      .then(([detail, categoryAnswer]) => {
        if (!stillShown) return
        setData(detail)
        setCategories(categoryAnswer.categories)
        setLoadError('')
      })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  const item = data && data.item
  const hasPhoto = Boolean(item && item.hasPhoto)
  const itemVersion = item ? item.version : 0
  useEffect(() => {
    if (!hasPhoto) return undefined
    let stillShown = true
    let url = ''
    apiRequest(`/api/items/${id}/photo`, { responseType: 'blob' })
      .then((blob) => {
        if (!stillShown || typeof URL.createObjectURL !== 'function') return
        url = URL.createObjectURL(blob)
        setPhotoUrl(url)
      })
      .catch(() => { if (stillShown) setPhotoUrl('') })
    return () => {
      stillShown = false
      if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
    }
  // A new picture is fetched whenever the item's version changes (a photo change raises it).
  }, [id, hasPhoto, itemVersion])

  const update = (field) => (event) => {
    code.renew()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  function open(kind) {
    code.renew()
    setError('')
    setMessage('')
    setAction(kind)
    if (kind === 'edit') setForm({ name: item.name, categoryId: item.categoryId, notes: item.notes || '' })
    else if (kind === 'adjust') setForm({ gross: gramsText(item.grossWeightMg), stone: gramsText(item.stoneWeightMg), other: gramsText(item.otherDeductionMg), cost: rupeesText(item.purchaseCostPaise), reason: '' })
    else setForm({ reason: '' })
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    let request
    if (action === 'edit') {
      request = { path: `/api/items/${id}`, method: 'PATCH', body: { expectedVersion: item.version, name: form.name, categoryId: form.categoryId, notes: form.notes } }
    } else {
      if (!form.reason || !form.reason.trim()) return setError('Enter a reason.')
      const base = { idempotencyKey: code.current(), expectedVersion: item.version, reason: form.reason.trim() }
      if (action === 'adjust') {
        const gross = parseGramsToMg(form.gross)
        const stone = parseGramsToMg(form.stone)
        const other = parseGramsToMg(form.other)
        const cost = parseOptionalRupees(form.cost)
        if (gross === null || stone === null || other === null) return setError('Weights must be grams with at most 3 decimals.')
        if (cost === null) return setError('Enter the cost in rupees with at most 2 decimals.')
        request = { path: `/api/items/${id}/adjust`, method: 'POST', body: { ...base, grossWeightMg: gross, stoneWeightMg: stone, otherDeductionMg: other, purchaseCostPaise: cost } }
      } else if (action === 'remove' || action === 'return') {
        request = { path: `/api/items/${id}/${action}`, method: 'POST', body: base }
      } else {
        request = { path: `/api/stock/movements/${action}/reverse`, method: 'POST', body: base }
      }
    }

    setBusy(true)
    try {
      await apiRequest(request.path, { method: request.method, body: request.body })
      code.renew()
      setAction(null)
      setMessage('Saved.')
      setReloadNumber((number) => number + 1)
      onChanged()
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 409) setReloadNumber((number) => number + 1)
    } finally {
      setBusy(false)
    }
  }

  function choosePhoto(event) {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    setError('')
    if (!['image/jpeg', 'image/png'].includes(file.type)) return setError('Choose a JPEG or PNG picture.')
    if (file.size > MAX_PHOTO_BYTES) return setError('The photo is too large (4 MB at most).')
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        await apiRequest(`/api/items/${id}/photo`, { method: 'POST', body: { expectedVersion: item.version, contentType: file.type, dataBase64: String(reader.result).split(',')[1] } })
        setMessage('Photo saved.')
        setReloadNumber((number) => number + 1)
        onChanged()
      } catch (problem) {
        setError(problem.message)
      }
    }
    reader.readAsDataURL(file)
  }

  if (loadError) return <><button type="button" className="link-button" onClick={onBack}>Back to items</button><Notice kind="error">{loadError}</Notice></>
  if (!item) return <p className="muted">Loading...</p>

  const needsReason = action && action !== 'edit'
  const reversing = action && !['edit', 'adjust', 'remove', 'return'].includes(action)

  return (
    <>
      <button type="button" className="link-button" onClick={onBack}>Back to items</button>
      <section className="card">
        <h2>{item.code} - {item.name} <span className={`badge ${statusBadge[item.status]}`}>{item.status}</span></h2>
        <div className="item-layout">
          <div className="item-photo">
            {photoUrl ? <img src={photoUrl} alt={`Photo of ${item.name}`} /> : <p className="muted">{item.hasPhoto ? 'Loading photo...' : 'No photo yet.'}</p>}
            <label className="link-button" htmlFor="item-photo-input">{item.hasPhoto ? 'Replace photo' : 'Add photo'}</label>
            <input id="item-photo-input" className="visually-hidden" type="file" accept="image/jpeg,image/png" onChange={choosePhoto} />
          </div>
          <dl className="facts">
            <dt>Category</dt><dd>{item.category}</dd>
            <dt>Metal and purity</dt><dd>{item.metalName} {item.purity}</dd>
            <dt>Gross weight</dt><dd>{formatGrams(item.grossWeightMg)} g</dd>
            <dt>Stone weight</dt><dd>{formatGrams(item.stoneWeightMg)} g</dd>
            <dt>Other deduction</dt><dd>{formatGrams(item.otherDeductionMg)} g</dd>
            <dt>Net metal weight</dt><dd>{formatGrams(item.netWeightMg)} g</dd>
            <dt>Purchase cost</dt><dd>Rs. {formatRupees(item.purchaseCostPaise)}</dd>
            <dt>Purchase date</dt><dd>{item.purchaseDate ? formatDate(item.purchaseDate) : '-'}</dd>
            <dt>Notes</dt><dd>{item.notes || '-'}</dd>
            <dt>Added by</dt><dd>{item.createdBy || '-'} on {new Date(item.createdAt).toLocaleDateString()}</dd>
          </dl>
        </div>
        <div className="row-actions">
          <button type="button" className="link-button" onClick={() => open('edit')}>Edit details</button>
          {item.status === 'available' && <button type="button" className="link-button" onClick={() => open('adjust')}>Correct weights or cost</button>}
          {item.status === 'available' && <button type="button" className="link-button" onClick={() => open('remove')}>Remove from stock</button>}
          {item.status === 'sold' && <button type="button" className="link-button" onClick={() => open('return')}>Customer returned it</button>}
          {item.status === 'available' && <button type="button" className="link-button" onClick={() => onPrintLabel(item.id)}>Print label</button>}
        </div>
      </section>

      <Notice kind="success">{message}</Notice>
      <Notice kind="error">{error}</Notice>

      {action && (
        <form className="card" onSubmit={submit}>
          <h2>{{ edit: 'Edit details', adjust: 'Correct weights or cost', remove: 'Remove from stock', return: 'Customer returned the item' }[action] || 'Reverse a stock change'}</h2>
          {action === 'edit' && (
            <div className="fields-row">
              <Field label="Item name" id="edit-name" value={form.name} onChange={update('name')} required />
              <div className="field">
                <label htmlFor="edit-category">Category</label>
                <select id="edit-category" value={form.categoryId} onChange={update('categoryId')}>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
              </div>
              <Field label="Notes" id="edit-notes" value={form.notes} onChange={update('notes')} />
            </div>
          )}
          {action === 'adjust' && (
            <div className="fields-row fields-row-4">
              <Field label="Gross weight (g)" id="adj-gross" value={form.gross} onChange={update('gross')} inputMode="decimal" />
              <Field label="Stone weight (g)" id="adj-stone" value={form.stone} onChange={update('stone')} inputMode="decimal" />
              <Field label="Other deduction (g)" id="adj-other" value={form.other} onChange={update('other')} inputMode="decimal" />
              <Field label="Purchase cost (Rs.)" id="adj-cost" value={form.cost} onChange={update('cost')} inputMode="decimal" />
            </div>
          )}
          {needsReason && <Field label="Reason" id="action-reason" value={form.reason} onChange={update('reason')} autoComplete="off" hint={reversing ? 'The original row stays in the history; an opposite row is added.' : 'Kept in the history and the audit record.'} />}
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : reversing ? 'Reverse' : 'Save'}</button>
            <button type="button" className="link-button" onClick={() => setAction(null)}>Cancel</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>History</h2>
        <table>
          <thead>
            <tr><th>When</th><th>Change</th><th className="number-cell">Weight (g)</th><th className="number-cell">Cost</th><th>Reason</th><th>By</th><th /></tr>
          </thead>
          <tbody>
            {data.movements.map((movement) => {
              const canReverse = REVERSIBLE.includes(movement.type) && !movement.reversedByMovementId && movement.referenceType !== 'invoice'
              return (
                <tr key={movement.id}>
                  <td>{new Date(movement.createdAt).toLocaleString()}</td>
                  <td>{TYPE_NAMES[movement.type] || movement.type}{movement.reversedByMovementId && <span className="badge badge-checking">Reversed</span>}</td>
                  <td className="number-cell">{movement.weightChangeMg > 0 ? '+' : ''}{formatGrams(movement.weightChangeMg)}</td>
                  <td className="number-cell">{movement.costChangePaise < 0 ? '-' : ''}Rs. {formatRupees(Math.abs(movement.costChangePaise))}</td>
                  <td>{movement.reason || ''}</td>
                  <td>{movement.createdBy || '-'}</td>
                  <td>{canReverse && <button type="button" className="link-button" onClick={() => open(movement.id)} aria-label={`Reverse ${TYPE_NAMES[movement.type].toLowerCase()} on ${new Date(movement.createdAt).toLocaleString()}`}>Reverse</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
    </>
  )
}
