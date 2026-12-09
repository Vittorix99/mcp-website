"use client"

import { formatEventDate, parseEventDate } from "@/lib/admin-next/events"

export function EventPicker({ events, value, onChange, label = "Evento" }) {
  const sorted = [...events].sort((a, b) => (parseEventDate(b.date)?.getTime() ?? 0) - (parseEventDate(a.date)?.getTime() ?? 0))
  return (
    <label className="an-field an-picker">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        {sorted.map((e) => <option key={e.id} value={e.id}>{e.title} · {formatEventDate(e)}</option>)}
      </select>
    </label>
  )
}
