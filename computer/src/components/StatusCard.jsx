const labels = {
  connected: 'Connected',
  failed: 'Not connected',
  checking: 'Checking...',
}

// Shows whether the website can reach the backend. "kind" is
// 'connected', 'failed' or 'checking'. "label" replaces the default badge text.
export default function StatusCard({ kind, title, message, details, label }) {
  return (
    <section className="card">
      <div className="card-heading">
        <h2>{title}</h2>
        <span className={`badge badge-${kind}`}>{label || labels[kind]}</span>
      </div>
      <p className="muted">{message}</p>
      {details && (
        <dl className="details">
          {details.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
