import { createFileRoute } from '@tanstack/react-router'
import { DocumentEditor } from '@/components/pdf/DocumentEditor'

export const Route = createFileRoute('/pdfs/watermark')({
  component: () => <DocumentEditor mode="watermark" />,
})
