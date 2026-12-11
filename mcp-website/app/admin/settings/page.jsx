"use client"

import { useEffect, useState } from "react"
import { Save, Loader2 } from "lucide-react"
import { getAllSettings, getSetting, setSetting } from "@/services/admin/settings"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { toast } from "sonner"
import { motion } from "framer-motion"
import { AdminLoading, AdminPageHeader } from "@/components/admin/AdminPageChrome"
import { resolveHomeTheme } from "@/lib/home/resolveHomeTheme"
import { excludeHomeTheme } from "@/lib/home/excludeHomeTheme"

const settingsListToMap = (items) => {
  return items.reduce((acc, item) => {
    if (!item?.key) return acc
    acc[item.key] = item.value
    return acc
  }, {})
}

const normalizeSettingsPayload = (payload) => {
  if (Array.isArray(payload?.settings)) {
    return settingsListToMap(payload.settings)
  }
  if (payload?.settings && typeof payload.settings === "object") {
    return payload.settings
  }
  return null
}

const settingValueToInput = (value) => {
  if (value === null || value === undefined) return ""
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

export default function SettingsPage() {
  const [settings, setSettings] = useState(null)
  const [loadingKey, setLoadingKey] = useState(null)

  const [homeThemeRaw, setHomeThemeRaw] = useState(null)
  const [homeThemeLoading, setHomeThemeLoading] = useState(true)
  const [activatingVariant, setActivatingVariant] = useState(null)
  const [confirmVariant, setConfirmVariant] = useState(null)

  useEffect(() => {
    getAllSettings()
      .then((res) => {
        if (res.error) {
          toast.error(`Errore: ${res.error}`)
        } else {
          const normalized = normalizeSettingsPayload(res)
          if (normalized) {
            setSettings(excludeHomeTheme(normalized))
          } else {
            toast.error("Formato risposta non valido")
          }
        }
      })
      .catch(() => toast.error("Errore di rete"))
  }, [])

  useEffect(() => {
    getSetting("home_theme")
      .then((res) => {
        setHomeThemeRaw(res)
      })
      .catch(() => toast.error("Errore di rete"))
      .finally(() => setHomeThemeLoading(false))
  }, [])

  const activeHomeVariant = resolveHomeTheme(homeThemeRaw)
  const rawHomeThemeValue = String(homeThemeRaw?.data?.value ?? "").trim().toLowerCase()
  const homeThemeLabel =
    activeHomeVariant === "doel"
      ? "Doel"
      : rawHomeThemeValue === "mix"
        ? "Mix"
        : "Mix (default)"

  const handlePreviewVariant = (variant) => {
    window.open(`/admin/home-preview?variant=${variant}`, "_blank")
  }

  const handleActivateVariant = async (variant) => {
    setActivatingVariant(variant)
    const result = await setSetting("home_theme", variant)
    if (result.error) {
      toast.error(`Errore attivazione home "${variant}": ${result.error}`)
    } else {
      toast.success(`Home "${variant}" attivata con successo ✅`)
      setHomeThemeRaw({ data: { value: variant } })
    }
    setActivatingVariant(null)
    setConfirmVariant(null)
  }

  const handleValueChange = (key, newValue) => {
    setSettings(prev => ({ ...prev, [key]: newValue }))
  }

  const handleSave = async (key) => {
    setLoadingKey(key)
    const result = await setSetting(key, settings[key])
    if (result.error) {
      toast.error(`Errore salvataggio "${key}": ${result.error}`)
    } else {
      toast.success(`"${key}" salvata con successo ✅`)
    }
    setLoadingKey(null)
  }

  if (!settings) {
    return <AdminLoading label="Caricamento impostazioni..." />
  }

  return (
    <motion.div
      className="max-w-3xl mx-auto mt-10 space-y-6 text-white px-4"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
    >
      <AdminPageHeader title="Impostazioni" />

      <Card className="bg-zinc-900 border-zinc-700 text-white">
        <CardHeader>
          <CardTitle>Home page</CardTitle>
          <CardDescription className="text-zinc-400">
            {homeThemeLoading ? "Caricamento variante attiva..." : `Variante attiva: ${homeThemeLabel}`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col sm:flex-row items-center gap-4 p-4 bg-zinc-800 border border-zinc-700 rounded-lg">
            <div className="font-mono text-sm w-full sm:w-1/3">Mix</div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handlePreviewVariant("mix")}
            >
              Preview Mix
            </Button>
            <Button
              size="sm"
              onClick={() => setConfirmVariant("mix")}
              disabled={activatingVariant === "mix"}
            >
              {activatingVariant === "mix" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                "Activate"
              )}
            </Button>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4 p-4 bg-zinc-800 border border-zinc-700 rounded-lg">
            <div className="font-mono text-sm w-full sm:w-1/3">Doel</div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handlePreviewVariant("doel")}
            >
              Preview Doel
            </Button>
            <Button
              size="sm"
              onClick={() => setConfirmVariant("doel")}
              disabled={activatingVariant === "doel"}
            >
              {activatingVariant === "doel" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                "Activate"
              )}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={confirmVariant !== null} onOpenChange={(open) => !open && setConfirmVariant(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Conferma attivazione</DialogTitle>
            <DialogDescription>
              {`Activate ${confirmVariant} on the public home? It will be visible within about 2 minutes.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmVariant(null)}>
              Annulla
            </Button>
            <Button
              onClick={() => handleActivateVariant(confirmVariant)}
              disabled={activatingVariant === confirmVariant}
            >
              {activatingVariant === confirmVariant ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                "Confirm"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="space-y-4">
        {Object.entries(settings).map(([key, value]) => (
          <div
            key={key}
            className="flex flex-col sm:flex-row items-center gap-4 p-4 bg-zinc-900 border border-zinc-700 rounded-lg"
          >
            <div className="font-mono text-sm w-full sm:w-1/3">{key}</div>

            {typeof value === "boolean" ? (
              <Switch
                checked={value}
                onCheckedChange={(v) => handleValueChange(key, v)}
              />
            ) : (
              <Input
                className="flex-1"
                value={settingValueToInput(value)}
                onChange={(e) => handleValueChange(key, e.target.value)}
              />
            )}

            <Button
              size="sm"
              onClick={() => handleSave(key)}
              disabled={loadingKey === key}
            >
              {loadingKey === key ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <Save className="w-4 h-4 mr-2" /> Salva
                </>
              )}
            </Button>
          </div>
        ))}
      </div>
    </motion.div>
  )
}
