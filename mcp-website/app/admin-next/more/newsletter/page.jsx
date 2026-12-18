"use client"

import { Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/admin-next/PageHeader"
import { LoadingList } from "@/components/admin-next/States"
import { CampaignsTab } from "@/components/admin-next/newsletter/CampaignsTab"
import { SubscribersTab } from "@/components/admin-next/newsletter/SubscribersTab"
import { ConsentsTab } from "@/components/admin-next/newsletter/ConsentsTab"
import { TransactionalTab } from "@/components/admin-next/newsletter/TransactionalTab"
import { FieldsTab, GroupsTab, SegmentsTab } from "@/components/admin-next/newsletter/ListTabs"

const TABS = [
  ["campagne", "Campagne", CampaignsTab],
  ["iscritti", "Iscritti", SubscribersTab],
  ["gruppi", "Gruppi", GroupsTab],
  ["segmenti", "Segmenti", SegmentsTab],
  ["campi", "Campi", FieldsTab],
  ["consensi", "Consensi", ConsentsTab],
  ["automatiche", "Email automatiche", TransactionalTab],
]

function Newsletter() {
  const router = useRouter()
  const params = useSearchParams()
  const current = TABS.find(([key]) => key === params.get("tab")) ?? TABS[0]
  const Tab = current[2]
  return (
    <>
      <PageHeader title="Newsletter" description="Campagne email, iscritti, consensi ed email automatiche." back={{ href: "/admin-next/more", label: "Altro" }} />
      <div className="an-seg an-seg-scroll" role="group" aria-label="Sezioni della newsletter" style={{ marginBottom: 14 }}>
        {TABS.map(([key, label]) => <button key={key} type="button" aria-pressed={current[0] === key} onClick={() => router.replace(`/admin-next/more/newsletter?tab=${key}`)}>{label}</button>)}
      </div>
      <Tab key={current[0]} />
    </>
  )
}

export default function NewsletterPage() {
  return <Suspense fallback={<LoadingList />}><Newsletter /></Suspense>
}
