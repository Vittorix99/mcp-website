"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { DataList } from "@/components/admin-next/DataList"
import { DetailPanel, Facts } from "@/components/admin-next/DetailPanel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { HtmlPreview, Notice, useSenderList } from "@/components/admin-next/newsletter/shared"
import { useNextEvents } from "@/hooks/use-admin-list"
import { buildEventCampaignTemplate, getEventPublicUrl, getEventTemplateTypes } from "@/lib/event-email-templates"
import { cancelSenderCampaignSchedule, copySenderCampaign, createSenderCampaign, deleteSenderCampaign, getSenderCampaign, getSenderCampaignStats, listSenderCampaigns, listSenderGroups, scheduleSenderCampaign, sendSenderCampaign, updateSenderCampaign } from "@/services/admin/sender"
import { unwrap } from "@/lib/admin-next/api"
import { EMPTY_CAMPAIGN, campaignFrom, campaignPayload, campaignStatus, extractHtml, groupIds, listOf, scheduleIso, statTotal, str, templateOverrides, validateCampaign } from "@/lib/admin-next/newsletter"

const day = (v) => (v && !Number.isNaN(new Date(v).getTime()) ? new Date(v).toLocaleDateString("it-IT") : "—")
const eventImage = (e) => [e?.photoPath, e?.image].map((v) => String(v ?? "").trim()).find((v) => /^https?:\/\//i.test(v)) ?? ""

function GroupPicker({ groups, value, onChange, failed }) {
  if (failed) return <p className="an-err" role="alert">I gruppi non si sono caricati: riprova ad aprire questo modulo.</p>
  if (!groups.length) return null
  return (
    <fieldset className="an-field"><legend className="an-sr">Gruppi destinatari</legend><span>Gruppi destinatari</span>
      {groups.map((g) => {
        const id = String(g.id)
        return <label className="an-check" key={id}><input type="checkbox" checked={value.includes(id)} onChange={() => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])} /> {g.title ?? g.name}</label>
      })}
    </fieldset>
  )
}

const NO_OVERRIDES = { ctaUrl: "", imageUrl: "", logoUrl: "", unsubscribeUrl: "" }
const OVERRIDES = [
  ["ctaUrl", "Link del pulsante (CTA URL)", "Pagina dell'evento"],
  ["imageUrl", "Immagine dell'evento (URL)", "Immagine dell'evento"],
  ["logoUrl", "Logo (URL)", "https://musiconnectingpeople.com/logo_white.png"],
  ["unsubscribeUrl", "Link o merge tag di disiscrizione", "{{unsubscribe_link}}"],
]

function CreateSheet({ open, onOpenChange, groups, groupsFailed, onCreated }) {
  const { events } = useNextEvents()
  const [form, setForm] = useState(EMPTY_CAMPAIGN)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")
  const [tpl, setTpl] = useState({ eventId: "", type: "event_announcement", includeLineup: true })
  const [overrides, setOverrides] = useState(NO_OVERRIDES)
  useEffect(() => { if (open) { setForm(EMPTY_CAMPAIGN); setErrors({}); setNote(""); setTpl((t) => ({ ...t, eventId: "" })); setOverrides(NO_OVERRIDES) } }, [open])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  // Another event starts from its own link and image; logo and unsubscribe stay as typed.
  function pickEvent(eventId) {
    const ev = events.find((e) => String(e.id) === eventId)
    setTpl((t) => ({ ...t, eventId }))
    setOverrides((o) => ({ ...o, ctaUrl: ev ? getEventPublicUrl(ev) || "" : "", imageUrl: ev ? eventImage(ev) : "" }))
  }

  function generate() {
    const ev = events.find((e) => String(e.id) === tpl.eventId)
    if (!ev) { setNote("Scegli un evento per generare il modello."); return }
    const built = buildEventCampaignTemplate({ type: tpl.type, event: ev, ctaUrl: getEventPublicUrl(ev), imageUrl: eventImage(ev), ...templateOverrides(overrides), includeLineup: tpl.includeLineup })
    setForm((f) => ({ ...f, title: built.title, subject: built.subject, content_html: built.html }))
    setNote("")
  }

  async function submit(e) {
    e.preventDefault()
    const found = validateCampaign(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true); setNote("")
    try { unwrap(await createSenderCampaign(campaignPayload(form))); await onCreated(); onOpenChange(false) } catch (err) { setNote(err.message) } finally { setBusy(false) }
  }

  return (
    <DetailPanel open={open} onOpenChange={(o) => !busy && onOpenChange(o)} title="Nuova campagna" description="Crea una campagna email">
      <form className="an-stack" onSubmit={submit} noValidate>
        <section className="an-box">
          <b>Parti da un evento (facoltativo)</b>
          <div className="an-form">
            <label className="an-field"><span>Evento</span><select value={tpl.eventId} onChange={(e) => pickEvent(e.target.value)}><option value="">Scegli…</option>{events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
            <label className="an-field"><span>Modello</span><select value={tpl.type} onChange={(e) => setTpl((t) => ({ ...t, type: e.target.value }))}>{getEventTemplateTypes().map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
            <label className="an-check wide"><input type="checkbox" checked={tpl.includeLineup} onChange={(e) => setTpl((t) => ({ ...t, includeLineup: e.target.checked }))} /> Includi la lineup</label>
            {OVERRIDES.map(([key, label, fallback]) => <div className="wide" key={key}><label className="an-field"><span>{label}</span><input value={overrides[key]} onChange={(e) => setOverrides((o) => ({ ...o, [key]: e.target.value }))} placeholder={fallback} autoComplete="off" spellCheck={false} /></label></div>)}
            <p className="wide"><small>Vuoto: vale il valore mostrato in grigio. Per le immagini serve un indirizzo http(s).</small></p>
          </div>
          <div className="an-actions"><button type="button" className="an-btn" onClick={generate}>Genera il modello</button></div>
        </section>
        <div className="an-form">
          <label className="an-field"><span>Titolo interno</span><input value={form.title} onChange={set("title")} autoComplete="off" /></label>
          <label className="an-field"><span>Mittente</span><input value={form.from_name} onChange={set("from_name")} aria-invalid={Boolean(errors.from_name)} />{errors.from_name ? <span className="an-err" role="alert">{errors.from_name}</span> : null}</label>
          <div className="wide"><label className="an-field"><span>Oggetto</span><input value={form.subject} onChange={set("subject")} aria-invalid={Boolean(errors.subject)} />{errors.subject ? <span className="an-err" role="alert">{errors.subject}</span> : null}</label></div>
        </div>
        <GroupPicker groups={groups} failed={groupsFailed} value={form.groups} onChange={(groups) => setForm((f) => ({ ...f, groups }))} />
        <label className="an-field"><span>Contenuto HTML</span><textarea rows={10} value={form.content_html} onChange={set("content_html")} spellCheck={false} style={{ fontFamily: "monospace" }} aria-invalid={Boolean(errors.content_html)} /><small>{form.content_html.length} caratteri</small>{errors.content_html ? <span className="an-err" role="alert">{errors.content_html}</span> : null}</label>
        <HtmlPreview html={form.content_html} />
        {note ? <Notice tone="error">{note}</Notice> : null}
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Creo…" : "Crea campagna"}</button><button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button></div>
      </form>
    </DetailPanel>
  )
}

function CampaignPanel({ id, groups, groupsFailed, onClose, onChanged }) {
  const [campaign, setCampaign] = useState(null)
  const [stats, setStats] = useState({})
  const [failed, setFailed] = useState(false)
  const [mode, setMode] = useState("view") // view | meta | html
  const [draft, setDraft] = useState({})
  const [when, setWhen] = useState("")
  const [busy, setBusy] = useState("")
  const [note, setNote] = useState("")
  const [confirm, setConfirm] = useState("")

  const load = useCallback(async () => {
    if (!id) return
    setFailed(false)
    const [c, ...s] = await Promise.allSettled([getSenderCampaign(id), ...["opens", "clicks", "unsubscribes", "bounces_hard", "bounces_soft"].map((t) => getSenderCampaignStats(id, t))])
    if (c.status !== "fulfilled" || c.value?.error) { setFailed(true); return }
    setCampaign(c.value?.data ?? c.value)
    setStats(Object.fromEntries(["opens", "clicks", "unsubscribes", "bounces_hard", "bounces_soft"].map((k, i) => [k, s[i].status === "fulfilled" && !s[i].value?.error ? statTotal(s[i].value) : null])))
  }, [id])
  useEffect(() => { setCampaign(null); setMode("view"); setNote(""); load() }, [id, load])

  async function act(key, fn, okText) {
    setBusy(key); setNote("")
    try { unwrap(await fn()); setNote(okText); await load(); await onChanged() } catch (e) { setNote(e.message) } finally { setBusy("") }
  }

  const status = campaignStatus(campaign?.status)
  const html = campaign ? extractHtml(campaign) : ""
  const canEdit = campaign && String(campaign.status).toLowerCase() !== "sent"

  return (
    <>
      <DetailPanel open={Boolean(id)} onOpenChange={(o) => !o && onClose()} title={campaign?.title || campaign?.subject || "Campagna"} description="Dettaglio campagna">
        {failed ? <ErrorState onRetry={load}>La campagna non si è caricata.</ErrorState> : !campaign ? <p aria-busy="true">Caricamento…</p> : (
          <div className="an-stack">
            <Facts items={[
              ["Stato", <StatusLabel key="s" tone={status.tone}>{status.label}</StatusLabel>],
              ["Oggetto", campaign.subject], ["Mittente", campaignFrom(campaign) || "—"],
              ["Creata", day(campaign.created_at ?? campaign.created)],
              ...(campaign.scheduled_at ? [["Programmata per", new Date(campaign.scheduled_at).toLocaleString("it-IT")]] : []),
            ]} />
            <dl className="an-figures" aria-label="Statistiche">
              {[["Aperture", "opens"], ["Click", "clicks"], ["Disiscrizioni", "unsubscribes"], ["Rimbalzi duri", "bounces_hard"], ["Rimbalzi morbidi", "bounces_soft"]].map(([label, key]) => <div key={key}><dt>{label}</dt><dd>{stats[key] ?? "—"}</dd></div>)}
            </dl>
            <div className="an-actions">
              <button type="button" className="an-btn primary" disabled={!canEdit || Boolean(busy)} onClick={() => setConfirm("send")}>Invia ora</button>
              <button type="button" className="an-btn" disabled={!canEdit || Boolean(busy)} onClick={() => { setWhen(""); setMode("schedule") }}>{String(campaign.status).toLowerCase() === "scheduled" ? "Cambia programmazione" : "Programma"}</button>
              {String(campaign.status).toLowerCase() === "scheduled" ? <button type="button" className="an-btn" disabled={Boolean(busy)} onClick={() => act("unschedule", () => cancelSenderCampaignSchedule(id), "Programmazione annullata.")}>Annulla programmazione</button> : null}
              <button type="button" className="an-btn" disabled={Boolean(busy)} onClick={() => act("copy", () => copySenderCampaign(id), "Campagna duplicata: la trovi nell'elenco.")}>Duplica</button>
              <button type="button" className="an-btn danger" disabled={Boolean(busy)} onClick={() => setConfirm("delete")}>Elimina</button>
            </div>
            {note ? <Notice>{note}</Notice> : null}

            {mode === "schedule" ? (
              <form className="an-box" onSubmit={(e) => { e.preventDefault(); const r = scheduleIso(when); if (r.error) { setNote(r.error); return } act("schedule", () => scheduleSenderCampaign(id, r.value), "Campagna programmata.").then(() => setMode("view")) }}>
                <label className="an-field"><span>Data e ora di invio</span><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
                <div className="an-actions"><button type="submit" className="an-btn primary" disabled={Boolean(busy)}>Programma</button><button type="button" className="an-btn" onClick={() => setMode("view")}>Chiudi</button></div>
              </form>
            ) : null}

            {canEdit && mode === "view" ? (
              <div className="an-actions">
                <button type="button" className="an-btn" onClick={() => { setDraft({ title: campaign.title ?? "", subject: campaign.subject ?? "", from_name: campaignFrom(campaign), groups: groupIds(campaign.groups) }); setMode("meta") }}>Modifica dati</button>
                <button type="button" className="an-btn" onClick={() => { setDraft({ html }); setMode("html") }}>Modifica HTML</button>
              </div>
            ) : null}

            {mode === "meta" ? (
              <form className="an-box" onSubmit={(e) => { e.preventDefault(); act("meta", () => updateSenderCampaign(id, { title: draft.title || undefined, subject: draft.subject || undefined, from_name: draft.from_name || undefined, groups: draft.groups }), "Dati salvati.").then(() => setMode("view")) }}>
                <label className="an-field"><span>Titolo interno</span><input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} /></label>
                <label className="an-field"><span>Oggetto</span><input value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} /></label>
                <label className="an-field"><span>Mittente</span><input value={draft.from_name} onChange={(e) => setDraft((d) => ({ ...d, from_name: e.target.value }))} /></label>
                <GroupPicker groups={groups} failed={groupsFailed} value={draft.groups} onChange={(g) => setDraft((d) => ({ ...d, groups: g }))} />
                <div className="an-actions"><button type="submit" className="an-btn primary" disabled={Boolean(busy)}>Salva</button><button type="button" className="an-btn" onClick={() => setMode("view")}>Annulla</button></div>
              </form>
            ) : null}
            {mode === "html" ? (
              <form className="an-box" onSubmit={(e) => { e.preventDefault(); act("html", () => updateSenderCampaign(id, { content_html: draft.html }), "HTML salvato.").then(() => setMode("view")) }}>
                <label className="an-field"><span>Contenuto HTML</span><textarea rows={12} value={draft.html} onChange={(e) => setDraft({ html: e.target.value })} spellCheck={false} style={{ fontFamily: "monospace" }} /></label>
                <HtmlPreview html={draft.html} />
                <div className="an-actions"><button type="submit" className="an-btn primary" disabled={Boolean(busy) || !draft.html?.trim()}>Salva HTML</button><button type="button" className="an-btn" onClick={() => setMode("view")}>Annulla</button></div>
              </form>
            ) : null}
            {mode === "view" ? <><b>Anteprima</b><HtmlPreview html={html} height={360} /></> : null}
          </div>
        )}
      </DetailPanel>
      <ConfirmDialog open={confirm === "send"} onOpenChange={(o) => !o && setConfirm("")} title="Inviare la campagna ora?" confirmLabel="Invia ora" onConfirm={async () => { unwrap(await sendSenderCampaign(id)); setNote("Campagna inviata."); await load(); await onChanged() }}>
        «{campaign?.title || campaign?.subject}» parte subito verso i destinatari. L&apos;invio non si può annullare.
      </ConfirmDialog>
      <ConfirmDialog open={confirm === "delete"} onOpenChange={(o) => !o && setConfirm("")} title="Eliminare la campagna?" danger confirmLabel="Elimina" onConfirm={async () => { unwrap(await deleteSenderCampaign(id)); await onChanged(); onClose() }}>
        Stai per eliminare «{campaign?.title || campaign?.subject}».
      </ConfirmDialog>
    </>
  )
}

export function CampaignsTab() {
  const fetcher = useCallback(() => listSenderCampaigns(), [])
  const { rows, failed, load } = useSenderList(fetcher)
  const [groups, setGroups] = useState([])
  const [groupsFailed, setGroupsFailed] = useState(false)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState(null)
  useEffect(() => {
    listSenderGroups().then((r) => {
      if (r?.error) { setGroupsFailed(true); return }
      setGroups(listOf(r))
    }).catch(() => setGroupsFailed(true))
  }, [])

  const columns = useMemo(() => [
    { key: "title", label: "Campagna", primary: true, render: (c) => c.title || c.subject || "—" },
    { key: "subject", label: "Oggetto", render: (c) => (c.title ? str(c.subject) : "") },
    { key: "status", label: "Stato", render: (c) => { const s = campaignStatus(c.status); return <StatusLabel tone={s.tone}>{s.label}</StatusLabel> } },
    { key: "created", label: "Creata", render: (c) => day(c.created_at ?? c.created) },
  ], [])

  return (
    <div className="an-stack">
      <div className="an-actions"><button type="button" className="an-btn primary" onClick={() => setCreating(true)}>Nuova campagna</button><button type="button" className="an-btn" onClick={load}>Aggiorna</button></div>
      {failed ? <ErrorState onRetry={load}>Le campagne non si sono caricate.</ErrorState> : !rows ? <LoadingList rows={4} />
        : rows.length === 0 ? <EmptyState title="Nessuna campagna">Crea la prima campagna email.</EmptyState>
        : <DataList caption="Campagne" columns={columns} rows={rows} getKey={(c) => c.id} onRowClick={(c) => setSelected(c.id)} />}
      <CreateSheet open={creating} onOpenChange={setCreating} groups={groups} groupsFailed={groupsFailed} onCreated={load} />
      <CampaignPanel id={selected} groups={groups} groupsFailed={groupsFailed} onClose={() => setSelected(null)} onChanged={load} />
    </div>
  )
}
