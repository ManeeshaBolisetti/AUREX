import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { parseGramsToMg, parseOptionalRupees } from '../../money'
import { useRequestCode } from '../../useRequestCode'

const EMPTY = { name: '', categoryId: '', supplierId: '', choice: 'GOLD|22K', gross: '', stone: '', other: '', cost: '', purchaseDate: '', notes: '' }

// Adds a new piece of jewellery. The code (for example GLD-000001) is made by the shop computer.
export default function AddItemForm({ onCreated }) {
  const [categories, setCategories] = useState([])
  const [purities, setPurities] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  useEffect(() => {
    let stillShown = true
    Promise.all([apiRequest('/api/categories'), apiRequest('/api/rates/purities')])
      .then(([categoryAnswer, purityAnswer]) => {
        if (!stillShown) return
        setCategories(categoryAnswer.categories)
        setPurities(purityAnswer.purities)
        setForm((old) => ({ ...old, categoryId: old.categoryId || categoryAnswer.categories[0]?.id || '' }))
      })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    // The supplier list is only a convenience: the form works without it.
    apiRequest('/api/suppliers').then((answer) => { if (stillShown) setSuppliers(answer.suppliers) }).catch(() => {})
    return () => { stillShown = false }
  }, [])

  const update = (field) => (event) => {
    code.renew()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    const gross = parseGramsToMg(form.gross)
    const stone = form.stone.trim() === '' ? 0 : parseGramsToMg(form.stone)
    const other = form.other.trim() === '' ? 0 : parseGramsToMg(form.other)
    const cost = parseOptionalRupees(form.cost)
    if (gross === null || gross < 1) return setError('Enter the gross weight in grams, with at most 3 decimals, for example 5.200.')
    if (stone === null || other === null) return setError('Stone weight and other deduction must be grams with at most 3 decimals.')
    if (gross - stone - other < 1) return setError('The net metal weight must be more than zero (gross weight minus stone weight and other deduction).')
    if (cost === null) return setError('Enter the purchase cost in rupees with at most 2 decimals.')

    const [metalCode, purity] = form.choice.split('|')
    setBusy(true)
    try {
      const result = await apiRequest('/api/items', {
        method: 'POST',
        body: {
          idempotencyKey: code.current(),
          name: form.name,
          categoryId: form.categoryId,
          metalCode,
          purity,
          grossWeightMg: gross,
          stoneWeightMg: stone,
          otherDeductionMg: other,
          purchaseCostPaise: cost,
          purchaseDate: form.purchaseDate || undefined,
          supplierId: form.supplierId || undefined,
          notes: form.notes.trim() || undefined,
        },
      })
      code.renew()
      setForm({ ...EMPTY, categoryId: form.categoryId, choice: form.choice, supplierId: form.supplierId })
      onCreated(result.item)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  const choices = purities.length ? purities : [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }]

  return (
    <form className="card" onSubmit={save}>
      <h2>Add an item</h2>
      <div className="fields-row">
        <Field label="Item name" id="add-name" value={form.name} onChange={update('name')} autoComplete="off" required />
        <div className="field">
          <label htmlFor="add-category">Category</label>
          <select id="add-category" value={form.categoryId} onChange={update('categoryId')}>
            {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-metal">Metal and purity</label>
          <select id="add-metal" value={form.choice} onChange={update('choice')}>
            {choices.map((item) => <option key={`${item.metalCode}|${item.purity}`} value={`${item.metalCode}|${item.purity}`}>{item.metalName} {item.purity}</option>)}
          </select>
        </div>
        <Field label="Gross weight (g)" id="add-gross" value={form.gross} onChange={update('gross')} inputMode="decimal" placeholder="5.200" autoComplete="off" required />
        <Field label="Stone weight (g)" id="add-stone" value={form.stone} onChange={update('stone')} inputMode="decimal" placeholder="0.000" autoComplete="off" />
        <Field label="Other deduction (g)" id="add-other" value={form.other} onChange={update('other')} inputMode="decimal" placeholder="0.000" autoComplete="off" />
        <Field label="Purchase cost (Rs.)" id="add-cost" value={form.cost} onChange={update('cost')} inputMode="decimal" placeholder="30000.00" autoComplete="off" />
        <Field label="Purchase date (optional)" id="add-date" type="date" value={form.purchaseDate} onChange={update('purchaseDate')} />
        {suppliers.length > 0 && (
          <div className="field">
            <label htmlFor="add-supplier">Supplier (optional)</label>
            <select id="add-supplier" value={form.supplierId} onChange={update('supplierId')}>
              <option value="">No supplier</option>
              {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
            </select>
          </div>
        )}
        <Field label="Notes (optional)" id="add-notes" value={form.notes} onChange={update('notes')} autoComplete="off" />
      </div>
      <p className="hint">Net metal weight = gross weight minus stone weight minus other deduction. You can add the photo after saving.</p>
      <Notice kind="error">{error}</Notice>
      <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Save item'}</button>
    </form>
  )
}
