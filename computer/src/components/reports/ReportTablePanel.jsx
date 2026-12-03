import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import ExportButtons from './ExportButtons'
import { apiRequest } from '../../api/client'
import { todayText } from '../../money'
import { PERIOD_CHOICES, periodFor } from './periods'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const GROUPS = [['detail', 'Every expense'], ['day', 'By day'], ['month', 'By month'], ['year', 'By year']]
const RIGHT = new Set(['money', 'weight', 'int', 'percent'])

// Any report built by the shop computer as a table. The screen shows the text the backend made
// for each cell; the Excel and PDF files come from the same table, so they match what is shown.
// "period" adds date choices; "groups" adds the expense grouping choice.
export default function ReportTablePanel({ reportKey, period: usesPeriod, groups, reloadKey }) {
  const [period, setPeriod] = useState(() => periodFor('month', todayText()))
  const [group, setGroup] = useState('detail')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const complete = !usesPeriod || (DATE.test(period.from) && DATE.test(period.to))

  const query = {}
  if (usesPeriod) { query.from = period.from; query.to = period.to }
  if (groups) query.group = group
  const queryText = new URLSearchParams(query).toString()

  useEffect(() => {
    if (!complete) return undefined
    let stillShown = true
    apiRequest(`/api/reports/table/${reportKey}?${queryText}`)
      .then((answer) => { if (stillShown) { setData(answer); setError('') } })
      .catch((problem) => { if (stillShown) { setData(null); setError(problem.message) } })
    return () => { stillShown = false }
  }, [reportKey, queryText, complete, reloadKey])

  const choose = (choice) => setPeriod(periodFor(choice, todayText()))
  const change = (field) => (event) => setPeriod((old) => ({ ...old, [field]: event.target.value }))

  return (
    <>
      {(usesPeriod || groups) && (
        <section className="card no-print">
          <h2>{usesPeriod ? 'Period' : 'Options'}</h2>
          {usesPeriod && (
            <>
              <div className="tabs" role="group" aria-label="Quick periods">
                {PERIOD_CHOICES.map(([choice, label]) => <button key={choice} type="button" className="tab" onClick={() => choose(choice)}>{label}</button>)}
              </div>
              <div className="fields-row">
                <Field label="From" id="table-from" type="date" value={period.from} max={todayText()} onChange={change('from')} />
                <Field label="To" id="table-to" type="date" value={period.to} max={todayText()} onChange={change('to')} />
              </div>
              {!complete && <Notice kind="error">Choose both dates.</Notice>}
            </>
          )}
          {groups && (
            <div className="field">
              <label htmlFor="table-group">Show</label>
              <select id="table-group" value={group} onChange={(event) => setGroup(event.target.value)}>
                {GROUPS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          )}
        </section>
      )}

      <Notice kind="error">{error}</Notice>
      {!data && !error && complete && <p className="muted">Loading...</p>}
      {data && (
        <section className="card">
          <div className="card-heading">
            <div>
              <h2>{data.title}</h2>
              <p className="muted">{data.subtitle}</p>
            </div>
            <ExportButtons reportKey={reportKey} query={query} />
          </div>
          {data.display.length === 0 ? <p className="muted">Nothing to show for this choice.</p> : (
            <table aria-label={data.title}>
              <thead>
                <tr>{data.columns.map((column) => <th key={column.key} className={RIGHT.has(column.type) ? 'number-cell' : undefined}>{column.title}</th>)}</tr>
              </thead>
              <tbody>
                {data.display.map((cells, rowIndex) => (
                  <tr key={rowIndex}>
                    {cells.map((text, index) => <Cell key={data.columns[index].key} column={data.columns[index]} text={text} bold={data.bold[rowIndex]} />)}
                  </tr>
                ))}
              </tbody>
              {data.totalsDisplay && (
                <tfoot>
                  <tr>{data.totalsDisplay.map((text, index) => <Cell key={data.columns[index].key} column={data.columns[index]} text={text} bold />)}</tr>
                </tfoot>
              )}
            </table>
          )}
          {data.notes.map((note) => <p key={note} className="hint">{note}</p>)}
        </section>
      )}
    </>
  )
}

function Cell({ column, text, bold }) {
  return <td className={RIGHT.has(column.type) ? 'number-cell' : undefined}>{bold ? <strong>{text}</strong> : text}</td>
}
