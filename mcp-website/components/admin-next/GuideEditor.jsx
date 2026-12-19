"use client"

import { useEffect, useState } from "react"
import { endpoints } from "@/config/endpoints"
import { safeFetch } from "@/lib/fetch"
import { unwrap } from "@/lib/admin-next/api"
import { SECTION_TYPES, emptySections, moveSection, newSection, removeSection, sortSections, updateSection } from "@/lib/admin-next/guide"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { ErrorState, LoadingList } from "@/components/admin-next/States"

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `s-${Date.now()}-${Math.random().toString(16).slice(2)}`)
const toast = (detail) => window.dispatchEvent(new CustomEvent("errorToast", { detail }))

// The guide shown to people with a ticket: ordered sections plus a publish switch.
export function GuideEditor({ eventId, slug, onDirtyChange }) {
  const [sections, setSections] = useState(null)
  const [published, setPublished] = useState(false)
  const [failed, setFailed] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [toggling, setToggling] = useState(false)
  const [message, setMessage] = useState("")

  async function load() {
    setFailed(false)
    try {
      const data = unwrap(await safeFetch(`${endpoints.admin.events.getGuide}?event_id=${eventId}`, "GET"))
      setPublished(Boolean(data?.published))
      setSections(sortSections(Array.isArray(data?.sections) ? data.sections : []))
      setDirty(false)
    } catch {
      setFailed(true)
    }
  }
  useEffect(() => { load() }, [eventId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving with unsaved edits asks first.
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (e) => { e.preventDefault(); e.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  // Switching tabs unmounts this editor without a page unload, so beforeunload alone
  // can't catch it: tell the parent whenever the dirty flag changes.
  useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])

  const change = (next) => { setSections(next); setDirty(true); setMessage("") }

  async function togglePublished(next) {
    setToggling(true)
    try {
      unwrap(await safeFetch(endpoints.admin.events.toggleGuidePublished, "PATCH", { event_id: eventId, published: next }))
      setPublished(next)
    } catch (e) { toast(e.message) } finally { setToggling(false) }
  }

  async function save() {
    const empty = emptySections(sections)
    if (empty.length) { setMessage(`Compila o elimina la sezione ${empty.join(", ")}: non ha titolo né testo.`); return }
    setSaving(true)
    setMessage("")
    try {
      unwrap(await safeFetch(endpoints.admin.events.updateGuide, "PUT", { event_id: eventId, guide: { published, sections } }))
      setDirty(false)
      setMessage("Guida salvata.")
    } catch (e) { setMessage(e.message) } finally { setSaving(false) }
  }

  if (failed) return <ErrorState onRetry={load}>La guida non si è caricata.</ErrorState>
  if (!sections) return <LoadingList rows={3} />

  return (
    <div className="an-stack">
      <div className="an-note">
        <label className="an-check">
          <input type="checkbox" checked={published} disabled={toggling} onChange={(e) => togglePublished(e.target.checked)} />
          Guida pubblicata: chi ha il biglietto può vederla
        </label>
        {published && slug ? <a href={`/events/${slug}/guide`} target="_blank" rel="noreferrer">Apri l&apos;anteprima</a> : null}
      </div>

      {sections.length === 0 ? <p className="an-note">Nessuna sezione. Aggiungine una per cominciare.</p> : null}
      {sections.map((s, i) => (
        <section className="an-box" key={s.id} aria-label={`Sezione ${i + 1}`}>
          <div className="an-toolbar" style={{ marginBottom: 0 }}>
            <b>Sezione {i + 1}</b>
            {!s.visible ? <StatusLabel tone="off">Nascosta</StatusLabel> : null}
            <span className="an-actions" style={{ marginLeft: "auto" }}>
              <button type="button" className="an-btn" disabled={i === 0} onClick={() => change(moveSection(sections, i, i - 1))} aria-label={`Sposta la sezione ${i + 1} in su`}>Su</button>
              <button type="button" className="an-btn" disabled={i === sections.length - 1} onClick={() => change(moveSection(sections, i, i + 1))} aria-label={`Sposta la sezione ${i + 1} in giù`}>Giù</button>
              <button type="button" className="an-btn danger" onClick={() => change(removeSection(sections, i))}>Elimina</button>
            </span>
          </div>
          <div className="an-form">
            <label className="an-field"><span>Tipo</span>
              <select value={s.type} onChange={(e) => change(updateSection(sections, i, { type: e.target.value }))}>{SECTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select>
            </label>
            <label className="an-field"><span>Titolo</span><input value={s.title ?? ""} onChange={(e) => change(updateSection(sections, i, { title: e.target.value }))} /></label>
            <div className="wide"><label className="an-field"><span>Contenuto</span><textarea rows={4} value={s.content ?? ""} onChange={(e) => change(updateSection(sections, i, { content: e.target.value }))} /></label></div>
            <label className="an-check wide"><input type="checkbox" checked={s.visible !== false} onChange={(e) => change(updateSection(sections, i, { visible: e.target.checked }))} /> Visibile nella guida</label>
          </div>
        </section>
      ))}

      <div className="an-actions">
        <button type="button" className="an-btn" onClick={() => change([...sections, newSection(sections.length, newId())])}>Aggiungi sezione</button>
        <button type="button" className="an-btn primary" disabled={saving || !dirty} onClick={save}>{saving ? "Salvo…" : "Salva guida"}</button>
        {dirty ? <StatusLabel tone="todo">Modifiche non salvate</StatusLabel> : null}
      </div>
      {message ? <p role="status" className="an-note">{message}</p> : null}
    </div>
  )
}
