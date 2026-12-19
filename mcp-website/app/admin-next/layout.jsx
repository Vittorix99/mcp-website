"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useUser } from "@/contexts/userContext"
import { ErrorProvider } from "@/contexts/errorContext"
import { AdminLoading } from "@/components/admin/AdminPageChrome"
import { AdminShell } from "@/components/admin-next/AdminShell"
import { routes } from "@/config/routes"
import { adminCache } from "@/lib/admin-next/data"

// Same access rule as the current admin (app/admin/layout.jsx): signed-in admins only.
export default function AdminNextLayout({ children }) {
  const { user, isAdmin, loading } = useUser()
  const router = useRouter()

  useEffect(() => {
    if (!loading && (!user || !isAdmin)) router.push(routes.error.notAdmin)
  }, [user, isAdmin, loading, router])

  // The lists cached in memory belong to the signed-in user: logout or a different user empties the others.
  const uid = user?.uid ?? null
  useEffect(() => { adminCache.retainOwner(uid) }, [uid])

  if (loading) return <AdminLoading />
  if (!user || !isAdmin) return null

  return (
    <ErrorProvider>
      <AdminShell>{children}</AdminShell>
    </ErrorProvider>
  )
}
