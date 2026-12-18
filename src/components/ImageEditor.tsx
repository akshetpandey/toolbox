import type { ReactNode } from 'react'
import { useProcessing } from '@/contexts/ProcessingContext'

export function ImageEditor({
  controls,
  children,
}: {
  controls: ReactNode
  children: ReactNode
}) {
  const { isProcessing } = useProcessing()
  return (
    <div data-slot="image-editor" className="@container min-w-0">
      <fieldset
        data-slot="image-toolbar"
        disabled={isProcessing}
        className="sticky top-0 z-10 flex min-w-0 flex-wrap items-center gap-1 border-b bg-card px-2 py-1 @3xl:gap-3 @3xl:px-4"
      >
        {controls}
      </fieldset>
      <div className="flex min-w-0 justify-center bg-[var(--desk)] p-3 sm:p-5">
        {children}
      </div>
    </div>
  )
}
