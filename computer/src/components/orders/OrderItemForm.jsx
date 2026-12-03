import { useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { MAKING_NAMES, buildOrderItem, itemToForm } from './describe'

// The boxes for one order item: what it is, its expected weight, its making charge and its price
// (fixed, or only estimated). "onSubmit" receives the item ready to send.
export default function OrderItemForm({ item, purities, submitLabel, onSubmit, onCancel }) {
  const [form, setForm] = useState(itemToForm(item))
  const [error, setError] = useState('')
  const choices = purities.length ? purities : [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }]
  const update = (field) => (event) => setForm((old) => ({ ...old, [field]: event.target.value }))

  function submit(event) {
    event.preventDefault()
    setError('')
    const built = buildOrderItem(form)
    if (built.error) return setError(built.error)
    onSubmit(built.item)
    if (!item) setForm(itemToForm(null))
  }

  return (
    <div className="item-form">
      <div className="fields-row fields-row-4">
        <Field label="Item description" id="order-item-description" value={form.description} onChange={update('description')} autoComplete="off" placeholder="Bridal necklace" />
        <div className="field">
          <label htmlFor="order-item-metal">Metal and purity</label>
          <select id="order-item-metal" value={form.choice} onChange={update('choice')}>
            {choices.map((entry) => <option key={`${entry.metalCode}|${entry.purity}`} value={`${entry.metalCode}|${entry.purity}`}>{entry.metalName} {entry.purity}</option>)}
          </select>
        </div>
        <Field label="Expected weight (g)" id="order-item-weight" value={form.weight} onChange={update('weight')} inputMode="decimal" autoComplete="off" hint="The real weight is confirmed when the invoice is made." />
        <div className="field">
          <label htmlFor="order-item-making-method">Making charge</label>
          <select id="order-item-making-method" value={form.makingMethod} onChange={update('makingMethod')}>
            {Object.entries(MAKING_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <Field label="Making charge value" id="order-item-making" value={form.making} onChange={update('making')} inputMode="decimal" autoComplete="off" />
        <div className="field">
          <label htmlFor="order-item-price-type">Price</label>
          <select id="order-item-price-type" value={form.priceType} onChange={update('priceType')}>
            <option value="estimated">Estimated (not final)</option>
            <option value="fixed">Fixed (agreed price)</option>
          </select>
        </div>
        <Field label={form.priceType === 'fixed' ? 'Agreed price (Rs.)' : 'Estimated price (Rs., optional)'} id="order-item-amount" value={form.amount} onChange={update('amount')} inputMode="decimal" autoComplete="off" />
      </div>
      <Notice kind="error">{error}</Notice>
      <div className="row-actions">
        <button type="button" className="button" onClick={submit}>{submitLabel}</button>
        {onCancel && <button type="button" className="link-button" onClick={onCancel}>Cancel</button>}
      </div>
    </div>
  )
}
