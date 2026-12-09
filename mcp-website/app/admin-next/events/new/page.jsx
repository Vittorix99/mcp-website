"use client"

import { useRouter } from "next/navigation"
import Link from "next/link"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EventForm } from "@/components/admin-next/EventForm"
import { createEvent } from "@/services/admin/events"
import { unwrap } from "@/lib/admin-next/api"

export default function NewEventPage() {
  const router = useRouter()

  async function create(payload) {
    const res = unwrap(await createEvent(payload))
    const id = res?.eventId ?? res?.id
    router.push(id ? `/admin-next/events/${id}` : "/admin-next/events")
  }

  return (
    <>
      <PageHeader title="Nuovo evento" actions={<Link className="an-btn" href="/admin-next/events">Torna agli eventi</Link>} />
      <div className="an-box"><EventForm onSubmit={create} onCancel={() => router.push("/admin-next/events")} submitLabel="Crea evento" /></div>
    </>
  )
}
