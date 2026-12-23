"use client"

import Link from "next/link"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { useUser } from "@/contexts/userContext"
import { logout } from "@/config/firebase"
import { moreSections, navItems } from "@/lib/admin-next/nav"

// On a phone this is also where Eventi, Tessere, Messaggi and Analytics live.
const PHONE_ONLY = new Set(["eventi", "tessere", "messaggi", "analytics"])
const HINT = {
  eventi: "Crea e modifica le serate, la guida e i codici sconto",
  tessere: "Soci, validità, rinnovi e wallet",
  messaggi: "Richieste dal modulo contatti",
  newsletter: "Campagne, iscritti, consensi ed email automatiche",
  analytics: "Vendite, ingressi e pubblico per evento",
  ordini: "Ordini attivi, recupero e anteprima rimborso PayPal",
  foto: "Album fotografici degli eventi",
  radio: "Stagioni ed episodi",
  impostazioni: "Valori del sito",
}

export default function MorePage() {
  const { user } = useUser()
  const items = [...navItems.filter((i) => PHONE_ONLY.has(i.key)).map((i) => ({ key: i.key, label: i.label, href: i.href, phoneOnly: true })), ...moreSections]
  return (
    <>
      <PageHeader title="Altro" description="Le altre aree dell'amministrazione." />
      <ul className="an-more">
        {items.map((item) => (
          <li key={item.key} className={item.phoneOnly ? "phone-only" : undefined}>
            <Link href={item.href}><b>{item.label}</b><small>{HINT[item.key]}</small></Link>
          </li>
        ))}
      </ul>
      <div className="an-box an-more-account">
        <p>Collegato come <b>{user?.email ?? "—"}</b></p>
        <div className="an-actions">
          <Link className="an-btn" href="/">Vai al sito pubblico</Link>
          <button type="button" className="an-btn" onClick={() => logout()}>Esci</button>
        </div>
      </div>
    </>
  )
}
