"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { DataList } from "@/components/admin-next/DataList"
import { StatusLabel } from "@/components/admin-next/StatusLabel"
import { ConfirmDialog } from "@/components/admin-next/ConfirmDialog"
import { EmptyState, ErrorState, LoadingList } from "@/components/admin-next/States"
import { EpisodeSheet, SeasonSheet } from "@/components/admin-next/RadioForms"
import { createEpisode, createSeason, deleteEpisode, deleteSeason, getEpisodes, getSeasons, publishEpisode, unpublishEpisode, updateEpisode, updateSeason } from "@/services/admin/radio"
import { unwrap } from "@/lib/admin-next/api"
import { filterEpisodes } from "@/lib/admin-next/radio"
import { formatDuration } from "@/lib/utils/radio"

const toast = (detail) => window.dispatchEvent(new CustomEvent("errorToast", { detail }))

export default function RadioPage() {
  const [seasons, setSeasons] = useState(null)
  const [episodes, setEpisodes] = useState(null)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState("all")
  const [seasonSheet, setSeasonSheet] = useState({ open: false, season: null })
  const [episodeSheet, setEpisodeSheet] = useState({ open: false, episode: null })
  const [confirm, setConfirm] = useState(null) // { kind: "season" | "episode", item }
  const [busyId, setBusyId] = useState("")

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [s, e] = await Promise.all([getSeasons(), getEpisodes()])
      unwrap(s); unwrap(e)
      setSeasons(Array.isArray(s) ? s : [])
      setEpisodes(Array.isArray(e) ? e : [])
    } catch { setFailed(true) }
  }, [])
  useEffect(() => { load() }, [load])

  const shown = useMemo(() => filterEpisodes(episodes ?? [], filter), [episodes, filter])
  const seasonName = (id) => seasons?.find((s) => s.id === id)?.name ?? "—"

  async function togglePublish(ep) {
    setBusyId(ep.id)
    try { unwrap(await (ep.isPublished ? unpublishEpisode : publishEpisode)(ep.id)); await load() } catch (e) { toast(e.message) } finally { setBusyId("") }
  }

  const seasonCols = [
    { key: "name", label: "Stagione", primary: true, render: (s) => s.name },
    { key: "year", label: "Anno", render: (s) => s.year ?? "—" },
    { key: "n", label: "Episodi", render: (s) => String((episodes ?? []).filter((e) => e.seasonId === s.id).length) },
    { key: "act", label: "", desktopOnly: false, render: (s) => (
      <span className="an-actions">
        <button type="button" className="an-btn" onClick={(e) => { e.stopPropagation(); setSeasonSheet({ open: true, season: s }) }}>Modifica</button>
        <button type="button" className="an-btn danger" onClick={(e) => { e.stopPropagation(); setConfirm({ kind: "season", item: s }) }}>Elimina</button>
      </span>
    ) },
  ]
  const episodeCols = [
    { key: "title", label: "Episodio", primary: true, render: (e) => `Ep. ${e.episodeNumber} · ${e.title}` },
    { key: "season", label: "Stagione", render: (e) => seasonName(e.seasonId) },
    { key: "dur", label: "Durata", render: (e) => formatDuration(e.duration) },
    { key: "pub", label: "Stato", render: (e) => (e.isPublished ? <StatusLabel tone="ok">Pubblicato</StatusLabel> : <StatusLabel tone="off">Bozza</StatusLabel>) },
    { key: "act", label: "", render: (e) => (
      <span className="an-actions">
        <button type="button" className="an-btn" disabled={busyId === e.id} onClick={(ev) => { ev.stopPropagation(); togglePublish(e) }}>{e.isPublished ? "Ritira" : "Pubblica"}</button>
        <button type="button" className="an-btn" onClick={(ev) => { ev.stopPropagation(); setEpisodeSheet({ open: true, episode: e }) }}>Modifica</button>
        <button type="button" className="an-btn danger" onClick={(ev) => { ev.stopPropagation(); setConfirm({ kind: "episode", item: e }) }}>Elimina</button>
      </span>
    ) },
  ]

  return (
    <>
      <PageHeader title="Radio" description="Stagioni ed episodi." back={{ href: "/admin-next/more", label: "Altro" }} />
      {failed ? <ErrorState onRetry={load}>La radio non si è caricata.</ErrorState> : !seasons || !episodes ? <LoadingList /> : (
        <div className="an-stack">
          <section aria-label="Stagioni">
            <div className="an-toolbar" style={{ alignItems: "center" }}><h2 style={{ fontSize: "1.125rem" }}>Stagioni</h2><button type="button" className="an-btn primary" onClick={() => setSeasonSheet({ open: true, season: null })}>Nuova stagione</button></div>
            {seasons.length ? <DataList caption="Stagioni" columns={seasonCols} rows={seasons} getKey={(s) => s.id} /> : <EmptyState title="Nessuna stagione">Crea una stagione prima di aggiungere episodi.</EmptyState>}
          </section>
          <section aria-label="Episodi">
            <div className="an-toolbar" style={{ alignItems: "end" }}>
              <h2 style={{ fontSize: "1.125rem", flex: "1 1 auto" }}>Episodi</h2>
              <label className="an-field"><span>Stagione</span><select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="all">Tutte</option>{seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <button type="button" className="an-btn primary" disabled={!seasons.length} onClick={() => setEpisodeSheet({ open: true, episode: null })}>Nuovo episodio</button>
            </div>
            {shown.length ? <DataList caption="Episodi" columns={episodeCols} rows={shown} getKey={(e) => e.id} /> : <EmptyState title="Nessun episodio">{filter === "all" ? "Aggiungi il primo episodio." : "Questa stagione non ha episodi."}</EmptyState>}
          </section>
        </div>
      )}

      <SeasonSheet open={seasonSheet.open} onOpenChange={(o) => setSeasonSheet((s) => ({ ...s, open: o }))} season={seasonSheet.season}
        onSubmit={async (payload) => { unwrap(seasonSheet.season ? await updateSeason(seasonSheet.season.id, payload) : await createSeason(payload)); await load() }} />
      <EpisodeSheet open={episodeSheet.open} onOpenChange={(o) => setEpisodeSheet((s) => ({ ...s, open: o }))} episode={episodeSheet.episode} seasons={seasons ?? []}
        onSubmit={async (payload) => { unwrap(episodeSheet.episode ? await updateEpisode(episodeSheet.episode.id, payload) : await createEpisode(payload)); await load() }} />
      <ConfirmDialog open={Boolean(confirm)} onOpenChange={(o) => !o && setConfirm(null)} danger
        title={confirm?.kind === "season" ? "Eliminare la stagione?" : "Eliminare l'episodio?"} confirmLabel="Elimina"
        onConfirm={async () => { unwrap(confirm.kind === "season" ? await deleteSeason(confirm.item.id) : await deleteEpisode(confirm.item.id)); await load() }}>
        {confirm?.kind === "season" ? `Stai per eliminare la stagione «${confirm?.item?.name}». Il server può rifiutare se ha episodi.` : `Stai per eliminare l'episodio «${confirm?.item?.title}».`}
      </ConfirmDialog>
    </>
  )
}
