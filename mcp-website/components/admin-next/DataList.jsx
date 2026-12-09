"use client"

// One list component for every admin list: table on desktop, cards on phone.
// column: { key, label, render?(row), primary?, money?, align?, phoneLabel?, desktopOnly? }
//  - desktopOnly: not shown on the phone cards (e.g. a selection checkbox)
//  - primary: the main cell (bold line + optional `secondary(row)` small line)
//  - money: right-aligned amount, shown next to the title on phone
export function DataList({ columns, rows, getKey, onRowClick, caption, secondary }) {
  const primary = columns.find((c) => c.primary) || columns[0]
  const money = columns.find((c) => c.money)
  const extras = columns.filter((c) => c !== primary && c !== money && !c.desktopOnly)
  const value = (col, row) => (col.render ? col.render(row) : row[col.key])

  return (
    <div className="an-list">
      <table className="an-table">
        {caption ? <caption className="an-sr">{caption}</caption> : null}
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} scope="col" className={col.money || col.align === "right" ? "num" : undefined}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = getKey(row)
            return (
              <tr
                key={key}
                data-clickable={onRowClick ? "true" : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((col, i) => (
                  <td key={col.key} className={col.money || col.align === "right" ? "num" : undefined}>
                    {col === primary ? (
                      <div className="an-cell-main">
                        {onRowClick ? (
                          <button type="button" className="an-btn quiet" style={{ minHeight: 44, padding: 0, textAlign: "left" }} onClick={(e) => { e.stopPropagation(); onRowClick(row) }}>
                            <b>{value(col, row)}</b>
                          </button>
                        ) : <b>{value(col, row)}</b>}
                        {secondary ? <small>{secondary(row)}</small> : null}
                      </div>
                    ) : value(col, row)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>

      <ul className="an-cards" aria-label={caption}>
        {rows.map((row) => {
          const Tag = onRowClick ? "button" : "div"
          return (
            <li key={getKey(row)}>
              <Tag className="an-card" type={onRowClick ? "button" : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}>
                <span className="an-card-main an-cell-main">
                  <b>{value(primary, row)}</b>
                  {secondary ? <small>{secondary(row)}</small> : null}
                </span>
                {money ? <span className="an-card-money">{value(money, row)}</span> : null}
                {extras.map((col) => {
                  const v = value(col, row)
                  if (v === null || v === undefined || v === "") return null
                  return <span key={col.key} className="an-card-extra" data-label={col.phoneLabel ?? col.label}>{v}</span>
                })}
              </Tag>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
