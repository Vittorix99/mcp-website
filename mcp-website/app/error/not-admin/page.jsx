import { ErrorBand } from "@/components/site/ErrorBand"

export default function NotAdminErrorPage() {
  return <ErrorBand title="Access Denied" text="Sorry, you don't have permission to access the admin area." />
}
