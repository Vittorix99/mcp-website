import { ErrorBand } from "@/components/site/ErrorBand"

export default function NotFound() {
  return (
    <ErrorBand
      code="404"
      title="Oops! Something went wrong"
      text="We're sorry, but an error occurred. Please try again later."
    />
  )
}
