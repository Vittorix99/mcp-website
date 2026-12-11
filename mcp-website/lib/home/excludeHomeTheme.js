export function excludeHomeTheme(map) {
  const { home_theme, ...rest } = map ?? {}
  return rest
}
