"use client"

import { useEffect, useRef, useState } from "react"
import * as Dialog from "@radix-ui/react-dialog"
import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from "firebase/storage"
import { storageBucket } from "@/config/firebase"
import { formatDuration } from "@/lib/utils/radio"
import { MAX_VIDEOS, episodePayload, isUploading, seasonPayload, toDateInputValue, validateEpisode, validateSeason } from "@/lib/admin-next/radio"

function Field({ label, error, hint, children }) {
  return (
    <label className="an-field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
      {error ? <span className="an-err" role="alert">{error}</span> : null}
    </label>
  )
}

function Sheet({ open, onOpenChange, busy, title, children }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="an-tokens an-overlay" />
        <Dialog.Content className="an-tokens an-panel" aria-describedby={undefined}>
          <div className="an-sheet-head"><Dialog.Title asChild><h2>{title}</h2></Dialog.Title><Dialog.Close className="an-btn" disabled={busy}>Chiudi</Dialog.Close></div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const ErrorLine = ({ text }) => (text ? <p className="an-note" role="alert" style={{ border: "2px solid var(--an-red)", background: "var(--an-white)", fontWeight: 700 }}>{text}</p> : null)

// `onSubmit(payload)` throws to keep the sheet open with the server's message.
export function SeasonSheet({ open, onOpenChange, season, onSubmit }) {
  const [form, setForm] = useState({ name: "", year: "", description: "" })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState("")
  useEffect(() => {
    if (!open) return
    setForm({ name: season?.name ?? "", year: season?.year ? String(season.year) : String(new Date().getFullYear()), description: season?.description ?? "" })
    setErrors({}); setSubmitError("")
  }, [open, season])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e) {
    e.preventDefault()
    const found = validateSeason(form)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true); setSubmitError("")
    try { await onSubmit(seasonPayload(form)); onOpenChange(false) } catch (err) { setSubmitError(err.message) } finally { setBusy(false) }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} busy={busy} title={season ? "Modifica stagione" : "Nuova stagione"}>
      <form className="an-sheet-body" onSubmit={submit} noValidate>
        <Field label="Nome" error={errors.name}><input value={form.name} onChange={set("name")} aria-invalid={Boolean(errors.name)} autoComplete="off" /></Field>
        <Field label="Anno" error={errors.year}><input inputMode="numeric" value={form.year} onChange={set("year")} aria-invalid={Boolean(errors.year)} /></Field>
        <Field label="Descrizione"><textarea rows={3} value={form.description} onChange={set("description")} /></Field>
        <ErrorLine text={submitError} />
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy}>{busy ? "Salvo…" : "Salva"}</button><button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button></div>
      </form>
    </Sheet>
  )
}

const newId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : String(Date.now()))

export function EpisodeSheet({ open, onOpenChange, episode, seasons, onSubmit }) {
  const creating = !episode
  const [tempId] = useState(newId)
  const storageId = episode?.id || tempId
  const [form, setForm] = useState({ soundcloudUrl: "", seasonId: "", episodeNumber: "", description: "", recordedAt: "" })
  const [videos, setVideos] = useState([])
  const [artwork, setArtwork] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const videoInput = useRef(null)
  const artInput = useRef(null)

  useEffect(() => {
    if (!open) return
    setForm({
      soundcloudUrl: "", seasonId: episode?.seasonId ?? seasons[0]?.id ?? "", episodeNumber: episode?.episodeNumber != null ? String(episode.episodeNumber) : "",
      description: episode?.description ?? "", recordedAt: toDateInputValue(episode?.recordedAt),
    })
    setVideos((episode?.videoUrls ?? []).map((url) => ({ url, name: decodeURIComponent(url.split("%2F").pop()?.split("?")[0] ?? "video"), progress: 100, error: null })))
    setArtwork(episode?.customArtworkUrl ? { url: episode.customArtworkUrl, name: "Artwork personalizzato", progress: 100, error: null } : null)
    setErrors({}); setSubmitError("")
  }, [open, episode, seasons])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const uploading = isUploading(videos, artwork)

  // Resumable upload with progress; the entry is found again by its storage path.
  function upload(file, path, onChange) {
    const task = uploadBytesResumable(ref(storageBucket, path), file)
    onChange({ url: null, name: file.name, progress: 0, error: null, storagePath: path })
    task.on("state_changed",
      (snap) => onChange({ progress: Math.round((snap.bytesTransferred / snap.totalBytes) * 100) }, path),
      () => onChange({ error: "Caricamento non riuscito" }, path),
      async () => onChange({ url: await getDownloadURL(task.snapshot.ref), progress: 100 }, path))
  }

  function pickVideos(e) {
    const files = Array.from(e.target.files || [])
    e.target.value = ""
    const room = MAX_VIDEOS - videos.filter((v) => !v.error).length
    files.slice(0, room).forEach((file) => {
      const path = `radio/videos/${storageId}/video_${Date.now()}_${Math.random().toString(16).slice(2, 6)}.${file.name.split(".").pop() || "mp4"}`
      upload(file, path, (patch, key) => (key ? setVideos((prev) => prev.map((v) => (v.storagePath === key ? { ...v, ...patch } : v))) : setVideos((prev) => [...prev, patch])))
    })
  }

  function pickArtwork(e) {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    const path = `radio/artwork/${storageId}/artwork_${Date.now()}.${file.name.split(".").pop() || "jpg"}`
    upload(file, path, (patch, key) => (key ? setArtwork((prev) => (prev?.storagePath === key ? { ...prev, ...patch } : prev)) : setArtwork(patch)))
  }

  async function removeStored(item) {
    if (item?.storagePath) { try { await deleteObject(ref(storageBucket, item.storagePath)) } catch { /* already gone */ } }
  }

  async function submit(e) {
    e.preventDefault()
    if (uploading) return
    const found = validateEpisode(form, { creating })
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true); setSubmitError("")
    try { await onSubmit(episodePayload(form, { creating, videos, artwork })); onOpenChange(false) } catch (err) { setSubmitError(err.message) } finally { setBusy(false) }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} busy={busy} title={creating ? "Nuovo episodio" : "Modifica episodio"}>
      <form className="an-sheet-body" onSubmit={submit} noValidate>
        {creating ? (
          <Field label="Link SoundCloud" error={errors.soundcloudUrl} hint="Titolo, durata, artwork e generi vengono importati da SoundCloud."><input type="url" value={form.soundcloudUrl} onChange={set("soundcloudUrl")} placeholder="https://soundcloud.com/…" aria-invalid={Boolean(errors.soundcloudUrl)} /></Field>
        ) : (
          <div className="an-note"><b>{episode.title}</b><br /><small>{formatDuration(episode.duration)}{episode.genres?.length ? ` · ${episode.genres.join(", ")}` : ""}</small></div>
        )}
        <div className="an-form">
          <Field label="Stagione" error={errors.seasonId}>
            <select value={form.seasonId} onChange={set("seasonId")} aria-invalid={Boolean(errors.seasonId)}>{seasons.map((s) => <option key={s.id} value={s.id}>{s.name}{s.year ? ` (${s.year})` : ""}</option>)}</select>
          </Field>
          <Field label="Numero episodio" error={errors.episodeNumber}><input inputMode="numeric" value={form.episodeNumber} onChange={set("episodeNumber")} aria-invalid={Boolean(errors.episodeNumber)} /></Field>
          <div className="wide"><Field label="Descrizione"><textarea rows={4} value={form.description} onChange={set("description")} /></Field></div>
          <Field label="Data di registrazione"><input type="date" value={form.recordedAt} onChange={set("recordedAt")} /></Field>
        </div>

        <section className="an-box" aria-label="Artwork personalizzato">
          <b>Artwork personalizzato</b>
          {artwork ? (
            <p>{artwork.name} {artwork.error ? <span className="an-err">{artwork.error}</span> : artwork.progress < 100 ? <progress value={artwork.progress} max="100" aria-label="Caricamento artwork" /> : "· pronto"}
              {" "}<button type="button" className="an-btn" onClick={() => { removeStored(artwork); setArtwork(null) }}>Rimuovi</button></p>
          ) : <button type="button" className="an-btn" onClick={() => artInput.current?.click()}>Carica immagine</button>}
          <input ref={artInput} type="file" accept="image/*" hidden onChange={pickArtwork} />
        </section>

        <section className="an-box" aria-label="Video">
          <b>Video (massimo {MAX_VIDEOS})</b>
          {videos.map((v, i) => (
            <p key={v.storagePath ?? v.url ?? i}>{v.name} {v.error ? <span className="an-err">{v.error}</span> : v.progress < 100 ? <progress value={v.progress} max="100" aria-label={`Caricamento di ${v.name}`} /> : "· pronto"}
              {" "}<button type="button" className="an-btn" onClick={() => { removeStored(v); setVideos((prev) => prev.filter((_, j) => j !== i)) }}>Rimuovi</button></p>
          ))}
          {videos.filter((v) => !v.error).length < MAX_VIDEOS ? <button type="button" className="an-btn" onClick={() => videoInput.current?.click()}>Carica video</button> : null}
          <input ref={videoInput} type="file" accept="video/*" multiple hidden onChange={pickVideos} />
        </section>

        <ErrorLine text={submitError} />
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={busy || uploading}>{uploading ? "Caricamento in corso…" : busy ? "Salvo…" : creating ? "Crea episodio" : "Aggiorna"}</button><button type="button" className="an-btn" disabled={busy} onClick={() => onOpenChange(false)}>Annulla</button></div>
      </form>
    </Sheet>
  )
}
