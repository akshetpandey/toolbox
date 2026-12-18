import { createFileRoute } from '@tanstack/react-router'
import { DocumentEditor } from '@/components/pdf/DocumentEditor'

export const Route = createFileRoute('/pdfs/redact')({
  component: () => <DocumentEditor mode="redact" />,
})
