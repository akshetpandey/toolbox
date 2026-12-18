import { SortableList, SortableItem } from '@/components/SortableList'
import { useWorkspaceTranslator as useTranslator } from '@/i18n/useWorkspaceTranslator'
import { arrayMove } from '@dnd-kit/sortable'
import { ArrowDown, ArrowUp, RotateCw, Trash2 } from 'lucide-react'
import {
  PDFPageThumbnail,
  usePDFThumbnails,
} from '@/components/PDFPageThumbnail'
import { Button } from '@/components/ui/button'
import type { PDFPageEdit } from '@/lib/pdf-edit'
export function PageGrid({
  file,
  pages,
  setEdits,
}: {
  file: File
  pages: PDFPageEdit[]
  setEdits: (next: PDFPageEdit[]) => void
}) {
  const t = useTranslator()
  const watch = usePDFThumbnails(file)
  const label = ({ index }: PDFPageEdit) =>
    t('pdfsOrganizePage') + ' ' + (index + 1)
  return (
    <div className="bg-muted p-3 sm:p-6">
      <h2 className="text-base font-semibold">
        {t('pdfsOrganizeArrangeYourPages')}
      </h2>
      <p className="my-2 text-sm text-muted-foreground">
        {t('pdfsOrganizeMoveRotateOrRemovePagesPage')}
      </p>
      <SortableList
        items={pages}
        id={(p) => String(p.index)}
        describe={label}
        onChange={setEdits}
      >
        <ol
          aria-label={t('pdfsOrganizeOutputPageOrder')}
          className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,10rem),1fr))] gap-3"
        >
          {pages.map(({ index, rotation }, position) => (
            <SortableItem
              key={index}
              id={String(index)}
              label={label(pages[position])}
              className="flex min-w-0 flex-col rounded-xl border bg-card p-2 shadow-card"
              handle={
                <>
                  <PDFPageThumbnail
                    index={index}
                    rotation={rotation}
                    watch={watch}
                    className="aspect-[4/5] size-auto w-full p-3 sm:size-auto sm:w-full"
                  />
                  <span className="absolute end-1 top-1 rounded bg-foreground/80 px-1.5 text-xs text-background">
                    {index + 1}
                  </span>
                </>
              }
            >
              <label className="mt-1 flex items-center justify-center gap-1 text-sm font-medium">
                {t('pdfsOrganizePage')}
                <input
                  type="number"
                  min={1}
                  max={pages.length}
                  aria-label={t('pdfsDragToReorder', {
                    filename: label(pages[position]),
                  })}
                  className="h-11 w-14 rounded-lg border text-center"
                  key={position}
                  defaultValue={position + 1}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                  }}
                  onBlur={(e) => {
                    const to = e.currentTarget.valueAsNumber - 1
                    if (pages[to] && to !== position)
                      setEdits(arrayMove(pages, position, to))
                    else e.currentTarget.value = String(position + 1)
                  }}
                />
                {rotation ? ' +' + rotation + '°' : ''}
              </label>
              <div className="flex justify-between">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-1/4"
                  aria-label={t('pdfsOrganizeMovePageUp', {
                    number: index + 1,
                  })}
                  disabled={position === 0}
                  onClick={() =>
                    setEdits(arrayMove(pages, position, position - 1))
                  }
                >
                  <ArrowUp
                    aria-hidden="true"
                    className="-rotate-90 rtl:rotate-90"
                  />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-1/4"
                  aria-label={t('pdfsOrganizeMovePageDown', {
                    number: index + 1,
                  })}
                  disabled={position === pages.length - 1}
                  onClick={() =>
                    setEdits(arrayMove(pages, position, position + 1))
                  }
                >
                  <ArrowDown
                    aria-hidden="true"
                    className="-rotate-90 rtl:rotate-90"
                  />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-1/4"
                  aria-label={t('pdfsOrganizeRotatePageClockwise', {
                    number: index + 1,
                  })}
                  onClick={() =>
                    setEdits(
                      pages.map((page) =>
                        page.index === index
                          ? { index, rotation: (rotation + 90) % 360 }
                          : page,
                      ),
                    )
                  }
                >
                  <RotateCw aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-11 w-1/4 text-muted-foreground hover:text-destructive"
                  aria-label={t('pdfsOrganizeRemovePage', {
                    number: index + 1,
                  })}
                  disabled={pages.length === 1}
                  onClick={() =>
                    setEdits(pages.filter((page) => page.index !== index))
                  }
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
            </SortableItem>
          ))}
        </ol>
      </SortableList>
    </div>
  )
}
