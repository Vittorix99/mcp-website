"use client"

import { PAGE_SIZES } from "@/lib/admin-next/list"

export function Pager({ page, onPage, pageSize, onPageSize }) {
  return (
    <div className="an-pager">
      <span className="an-count" role="status">
        {page.total === 0 ? "Nessun risultato" : `${page.from}–${page.to} di ${page.total}`}
      </span>
      <div className="an-actions">
        <label className="an-per-page">
          Righe
          <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <button type="button" className="an-btn" disabled={page.page <= 1} onClick={() => onPage(page.page - 1)}>Indietro</button>
        <button type="button" className="an-btn" disabled={page.page >= page.pageCount} onClick={() => onPage(page.page + 1)}>Avanti</button>
      </div>
    </div>
  )
}
