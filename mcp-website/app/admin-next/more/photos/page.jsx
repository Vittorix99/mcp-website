"use client"

import { useEffect, useMemo, useState } from "react"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EmptyState, LoadingList } from "@/components/admin-next/States"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { useAdminAlbums } from "@/hooks/useAdminAlbums"
import { getImageUrl } from "@/config/firebaseStorage"

const folderName = (v) => v.toLowerCase().replace(/[^a-z0-9_.-]/g, "_")

function AlbumCard({ album, busy, onCover, onDelete }) {
  const [url, setUrl] = useState(null)
  const [file, setFile] = useState(null)
  useEffect(() => {
    let live = true
    getImageUrl(`foto/${album.photoPath}`, "cover.jpg").then((u) => live && setUrl(u)).catch(() => live && setUrl(null))
    return () => { live = false }
  }, [album.photoPath])
  return (
    <li className="an-box an-album">
      {url ? <img src={url} alt={`Copertina di ${album.event?.title ?? album.photoPath}`} /> : <div className="an-album-empty">Nessuna copertina</div>}
      <b>{album.event?.title || "Album senza evento"}</b>
      <small>{album.photoPath}</small>
      <label className="an-field"><span>Nuova copertina</span><input type="file" accept="image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
      <div className="an-actions">
        <button type="button" className="an-btn" disabled={!file || busy} onClick={() => { onCover(album.photoPath, file); setFile(null) }}>Cambia copertina</button>
        <button type="button" className="an-btn danger" disabled={busy} onClick={() => onDelete(album)}>Elimina album</button>
      </div>
    </li>
  )
}

export default function PhotosPage() {
  const { albums, events, loading, createAlbum, deleteAlbum, refresh, updateAlbumCover } = useAdminAlbums()
  const [eventId, setEventId] = useState("")
  const [path, setPath] = useState("")
  const [cover, setCover] = useState(null)
  const [photos, setPhotos] = useState([])
  const [progress, setProgress] = useState(0)
  const [toDelete, setToDelete] = useState(null)
  const [formKey, setFormKey] = useState(0)

  const free = useMemo(() => (events ?? []).filter((e) => !e.photoPath && e.title), [events])
  const ready = eventId && path && cover && photos.length > 0

  async function create(e) {
    e.preventDefault()
    if (!ready) return
    // useAdminAlbums().createAlbum (shared with the legacy admin) never throws and never
    // reports success: on failure it only dispatches the toast event and resolves normally.
    // Listen for that event instead of modifying the shared hook, so a failed upload keeps
    // the operator's selected files instead of silently clearing them.
    let failed = false
    const onFailure = () => { failed = true }
    window.addEventListener("errorToast", onFailure)
    try {
      await createAlbum(eventId, path, cover, photos, setProgress)
    } finally {
      window.removeEventListener("errorToast", onFailure)
    }
    if (!failed) { setEventId(""); setPath(""); setCover(null); setPhotos([]); setProgress(0); setFormKey((k) => k + 1) }
  }

  return (
    <>
      <PageHeader title="Foto" description="Album fotografici collegati agli eventi." back={{ href: "/admin-next/more", label: "Altro" }} actions={<button type="button" className="an-btn" onClick={refresh} disabled={loading}>Aggiorna</button>} />
      <form className="an-box" onSubmit={create} key={formKey}>
        <h2 style={{ fontSize: "1rem" }}>Nuovo album</h2>
        <div className="an-form">
          <label className="an-field"><span>Evento</span>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} disabled={loading}>
              <option value="">{free.length ? "Scegli un evento…" : "Nessun evento disponibile"}</option>
              {free.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select>
          </label>
          <label className="an-field"><span>Nome cartella</span><input value={path} onChange={(e) => setPath(folderName(e.target.value))} placeholder="party_maggio_2025" disabled={loading} autoComplete="off" /></label>
          <label className="an-field"><span>Copertina (JPG o PNG)</span><input type="file" accept="image/jpeg,image/png" onChange={(e) => setCover(e.target.files?.[0] ?? null)} disabled={loading} /></label>
          <label className="an-field"><span>Foto dell&apos;evento (anche più di una)</span><input type="file" accept="image/*" multiple onChange={(e) => setPhotos(Array.from(e.target.files ?? []))} disabled={loading} /></label>
        </div>
        {progress > 0 ? <progress value={progress} max="100" aria-label="Avanzamento del caricamento" style={{ width: "100%" }} /> : null}
        <div className="an-actions"><button type="submit" className="an-btn primary" disabled={loading || !ready}>{loading ? "Carico…" : "Crea e carica album"}</button></div>
      </form>

      <h2 style={{ fontSize: "1.125rem", margin: "22px 0 10px" }}>Album esistenti</h2>
      {loading && albums.length === 0 ? <LoadingList rows={3} />
        : albums.length === 0 ? <EmptyState title="Nessun album">Crea il primo album con il modulo qui sopra.</EmptyState>
        : <ul className="an-albums">{albums.map((a) => <AlbumCard key={a.photoPath} album={a} busy={loading} onCover={updateAlbumCover} onDelete={setToDelete} />)}</ul>}

      <ConfirmDialog open={Boolean(toDelete)} onOpenChange={(o) => !o && setToDelete(null)} title="Eliminare l'album?" danger confirmLabel="Elimina album" requireText={toDelete?.photoPath} onConfirm={async () => { await deleteAlbum(toDelete.photoPath) }}>
        Vengono cancellate tutte le foto della cartella «{toDelete?.photoPath}». Non si può annullare.
      </ConfirmDialog>
    </>
  )
}
