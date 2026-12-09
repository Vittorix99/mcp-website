// Status as text AND colour, never colour alone.
export function StatusLabel({ tone = "off", children }) {
  return <span className={`an-chip ${tone}`}>{children}</span>
}
