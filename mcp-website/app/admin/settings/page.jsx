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
import toast from "react-hot-toast"
import { motion } from "framer-motion"
import { AdminLoading, AdminPageHeader } from "@/components/admin/AdminPageChrome"
import { ActivateVariantDialog } from "@/components/admin/ActivateVariantDialog"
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

  const handleVariantActivated = (variant) => {
    setHomeThemeRaw({ data: { value: variant } })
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
            <Button size="sm" onClick={() => setConfirmVariant("mix")}>
              Activate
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
            <Button size="sm" onClick={() => setConfirmVariant("doel")}>
              Activate
            </Button>
          </div>
        </CardContent>
      </Card>

      <ActivateVariantDialog
        open={confirmVariant !== null}
        variant={confirmVariant}
        onOpenChange={(open) => !open && setConfirmVariant(null)}
        onActivated={handleVariantActivated}
      />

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
