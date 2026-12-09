"use client"

import Link from "next/link"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { EmptyState } from "@/components/admin-next/States"

// Slice 1 replaces this with the real "Serata" screen.
export default function SerataPage() {
  return (
    <>
      <PageHeader title="Serata" />
      <EmptyState title="In costruzione">
        La schermata Serata arriva con lo slice 1. Le altre sezioni sono ancora nell&apos;admin di oggi.
        <br />
        <Link href="/admin-next/componenti">Vedi i componenti</Link>
      </EmptyState>
    </>
  )
}
