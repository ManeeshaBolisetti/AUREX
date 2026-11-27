// A label with its input, joined so screen readers and clicking the label both work.
export default function Field({ label, id, hint, ...inputProps }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} {...inputProps} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}
