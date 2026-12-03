import { useEffect, useState } from 'react'
import Field from '../components/Field'
import Notice from '../components/Notice'
import PairComputerForm from '../components/PairComputerForm'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'

const PAGE = 50
const EMPTY = { from: '', to: '', module: '', action: '', userId: '', search: '' }
const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'medium' })

function Details({ entry }) {
  return (
    <div className="audit-details">
      {entry.recordId && <p className="hint">Record: {entry.recordId}</p>}
      {entry.device && <p className="hint">Device: {entry.device}</p>}
      {entry.previous !== null && <><strong>Before</strong><pre>{JSON.stringify(entry.previous, null, 2)}</pre></>}
      {entry.next !== null && <><strong>After</strong><pre>{JSON.stringify(entry.next, null, 2)}</pre></>}
      {entry.previous === null && entry.next === null && <p className="muted">No details were saved for this change.</p>}
    </div>
  )
}

// The audit history: every important change, who made it and when. It can only be read here;
// the database itself refuses to change or delete these records.
export default function AuditPage() {
  const { computerApproved } = useAuth()
  const [filters, setFilters] = useState(EMPTY)
  const [applied, setApplied] = useState(EMPTY)
  const [offset, setOffset] = useState(0)
  const [choices, setChoices] = useState({ modules: [], actions: [], users: [] })
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)

  useEffect(() => {
    if (!computerApproved) return
    apiRequest('/api/audit/choices').then(setChoices).catch(() => {})
  }, [computerApproved])

  useEffect(() => {
    if (!computerApproved) return undefined
    let stillShown = true
    const query = new URLSearchParams({ limit: PAGE, offset })
    Object.entries(applied).forEach(([key, value]) => { if (value) query.set(key, value) })
    apiRequest(`/api/audit?${query}`)
      .then((answer) => { if (stillShown) { setData(answer); setError(''); setOpen(null) } })
      .catch((problem) => { if (stillShown) { setData(null); setError(problem.message) } })
    return () => { stillShown = false }
  }, [computerApproved, applied, offset])

  const change = (field) => (event) => setFilters((old) => ({ ...old, [field]: event.target.value }))
  const search = (event) => { event.preventDefault(); setOffset(0); setApplied(filters) }
  const clear = () => { setFilters(EMPTY); setOffset(0); setApplied(EMPTY) }

  if (!computerApproved) return <PairComputerForm />
  const last = data ? Math.min(offset + data.entries.length, data.total) : 0
  return (
    <>
      <h1>Audit history</h1>
      <p className="muted">Every important change: who made it, when, and what it was before and after. This list can only be read, never edited or deleted.</p>

      <form className="card" onSubmit={search} aria-label="Audit filters">
        <div className="fields-row">
          <Field label="From" id="audit-from" type="date" value={filters.from} onChange={change('from')} />
          <Field label="To" id="audit-to" type="date" value={filters.to} onChange={change('to')} />
          <Field label="Search" id="audit-search" value={filters.search} onChange={change('search')} placeholder="action, person or record id" />
        </div>
        <div className="fields-row">
          <div className="field">
            <label htmlFor="audit-module">Area</label>
            <select id="audit-module" value={filters.module} onChange={change('module')}>
              <option value="">All areas</option>
              {choices.modules.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="audit-action">Action</label>
            <select id="audit-action" value={filters.action} onChange={change('action')}>
              <option value="">All actions</option>
              {choices.actions.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="audit-user">Person</label>
            <select id="audit-user" value={filters.userId} onChange={change('userId')}>
              <option value="">Everyone</option>
              {choices.users.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
            </select>
          </div>
        </div>
        <div className="actions">
          <button type="submit" className="button">Show</button>
          <button type="button" className="link-button" onClick={clear}>Clear filters</button>
        </div>
      </form>

      <Notice kind="error">{error}</Notice>
      {!data && !error && <p className="muted">Loading...</p>}
      {data && (
        <section className="card">
          <h2>{data.total === 0 ? 'Nothing found' : `${offset + 1} to ${last} of ${data.total}`}</h2>
          {data.entries.length > 0 && (
            <table aria-label="Audit entries">
              <thead><tr><th>When</th><th>Person</th><th>Area</th><th>Action</th><th /></tr></thead>
              <tbody>
                {data.entries.map((entry) => (
                  <Row key={entry.id} entry={entry} isOpen={open === entry.id} onToggle={() => setOpen(open === entry.id ? null : entry.id)} />
                ))}
              </tbody>
            </table>
          )}
          <div className="actions">
            <button type="button" className="button secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Newer</button>
            <button type="button" className="button secondary" disabled={last >= data.total} onClick={() => setOffset(offset + PAGE)}>Older</button>
          </div>
        </section>
      )}
    </>
  )
}

function Row({ entry, isOpen, onToggle }) {
  return (
    <>
      <tr>
        <td>{when(entry.at)}</td>
        <td>{entry.userName}</td>
        <td>{entry.module}</td>
        <td>{entry.action}</td>
        <td><button type="button" className="link-button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} details of ${entry.action}`} onClick={onToggle}>{isOpen ? 'Hide' : 'Details'}</button></td>
      </tr>
      {isOpen && <tr><td colSpan={5}><Details entry={entry} /></td></tr>}
    </>
  )
}
