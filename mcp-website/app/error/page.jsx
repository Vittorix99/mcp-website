import { ErrorBand } from "@/components/site/ErrorBand"

export default function ErrorPage() {
  return (
    <ErrorBand
      title="Oops! Something went wrong"
      text="We're sorry, but an error occurred. Please try again later."
    />
  )
}
