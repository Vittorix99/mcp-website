const HOME_THEMES = ["mix", "doel"]

export function resolveHomeTheme(settingResult) {
  const value = String(settingResult?.data?.value ?? "").trim().toLowerCase()
  return HOME_THEMES.includes(value) ? value : "mix"
}
