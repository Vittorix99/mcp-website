import { StackedBars } from "@/components/admin-next/StackedBars"

const GENDERS = [
  { key: "male", label: "Maschio", color: "#2a78d6" },
  { key: "female", label: "Femmina", color: "#ff5a14" },
  { key: "nd", label: "Non indicato", color: "#8a857a" },
]
const PEOPLE = [{ key: "n", label: "Persone", color: "#2a78d6" }]
const share = (n, total) => (total > 0 ? `${((n / total) * 100).toFixed(1).replace(".", ",")}%` : "0%")

// Gender and age of one event's participants. `stats` comes from eventStats().
export function Audience({ stats: s }) {
  return (
    <>
      <section className="an-box" aria-label="Distribuzione per genere">
        <b>Genere</b>
        <StackedBars label="Partecipanti per genere" series={PEOPLE} rows={GENDERS.map(({ key, label, color }) => (
          { label, color, values: { n: s.gender[key] }, note: `${s.gender[key]} · ${share(s.gender[key], s.total)}` }
        ))} />
      </section>
      <section className="an-box" aria-label="Distribuzione per età e genere">
        <b>Età</b>
        {s.aged ? <StackedBars label="Partecipanti per fascia d'età e genere" series={GENDERS} rows={s.ages.map((a) => (
          { label: a.label, values: { male: a.male, female: a.female, nd: a.nd }, note: `${a.total} · ${share(a.total, s.aged)}` }
        ))} /> : <p>Nessuna età disponibile.</p>}
        <p><small>Persone con età nota, dai 18 anni: {s.aged} su {s.total}.</small></p>
      </section>
    </>
  )
}
