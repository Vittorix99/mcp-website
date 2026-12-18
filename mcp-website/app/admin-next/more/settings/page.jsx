"use client"

import { useCallback, useEffect, useState } from "react"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { ErrorState, LoadingList } from "@/components/admin-next/States"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { getAllSettings, setSetting } from "@/services/admin/settings"
import { unwrap } from "@/lib/admin-next/api"
import { fromInput, normalizeSettings, toInput } from "@/lib/admin-next/settings"

export default function SettingsPage() {
  const [saved, setSaved] = useState(null) // last values from the server
  const [draft, setDraft] = useState({})
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState("")
  const [notes, setNotes] = useState({})

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const map = normalizeSettings(unwrap(await getAllSettings()))
      if (!map) throw new Error("format")
      setSaved(map)
      setDraft(Object.fromEntries(Object.entries(map).map(([k, v]) => [k, typeof v === "boolean" ? v : toInput(v)])))
    } catch {
      setFailed(true)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const changed = (key) => (typeof saved[key] === "boolean" ? draft[key] !== saved[key] : draft[key] !== toInput(saved[key]))

  async function save(key) {
    const parsed = fromInput(draft[key], saved[key])
    if (parsed.error) { setNotes((n) => ({ ...n, [key]: parsed.error })); return }
    setBusy(key)
    setNotes((n) => ({ ...n, [key]: "" }))
    try {
      unwrap(await setSetting(key, parsed.value))
      setSaved((s) => ({ ...s, [key]: parsed.value }))
      setNotes((n) => ({ ...n, [key]: "Salvato." }))
    } catch (e) {
      setNotes((n) => ({ ...n, [key]: e.message }))
    } finally {
      setBusy("")
    }
  }

  return (
    <>
      <PageHeader title="Impostazioni" description="Valori del sito. Ogni riga si salva da sola." back={{ href: "/admin-next/more", label: "Altro" }} />
      {failed ? <ErrorState onRetry={load}>Le impostazioni non si sono caricate.</ErrorState>
        : !saved ? <LoadingList rows={4} />
        : Object.keys(saved).length === 0 ? <p className="an-note">Nessuna impostazione.</p>
        : (
          <div className="an-stack">
            {Object.keys(saved).map((key) => (
              <form key={key} className="an-box an-setting" onSubmit={(e) => { e.preventDefault(); save(key) }}>
                <label className="an-field">
                  <span><code>{key}</code></span>
                  {typeof saved[key] === "boolean" ? (
                    <span className="an-check"><input type="checkbox" checked={Boolean(draft[key])} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.checked }))} /> {draft[key] ? "Attivo" : "Non attivo"}</span>
                  ) : (
                    <input value={draft[key] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} />
                  )}
                </label>
                <div className="an-actions">
                  <button type="submit" className="an-btn primary" disabled={busy === key || !changed(key)}>{busy === key ? "Salvo…" : "Salva"}</button>
                  {changed(key) ? <StatusLabel tone="todo">Modificato</StatusLabel> : null}
                </div>
                {notes[key] ? <p role="status">{notes[key]}</p> : null}
              </form>
            ))}
          </div>
        )}
    </>
  )
}
