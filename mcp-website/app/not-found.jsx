import { ErrorBand } from "@/components/site/ErrorBand"

export default function NotFound() {
  return (
    <ErrorBand
      code="404"
      title="Page not found"
      text="The page you're looking for doesn't exist or has moved."
    />
  )
}
