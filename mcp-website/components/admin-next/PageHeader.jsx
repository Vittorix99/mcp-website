export function PageHeader({ title, description, actions }) {
  return (
    <header className="an-head">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="an-actions">{actions}</div> : null}
    </header>
  )
}
