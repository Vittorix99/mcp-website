import Link from "next/link"

export function PageHeader({ title, description, actions, back }) {
  return (
    <header className="an-head">
      <div>
        {back ? <Link className="an-back" href={back.href}><span aria-hidden="true">← </span>{back.label}</Link> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="an-actions">{actions}</div> : null}
    </header>
  )
}
