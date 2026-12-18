import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'
import type { ReactNode } from 'react'
import { useWorkspaceTranslator } from '@/i18n/useWorkspaceTranslator'
import { useProcessing } from '@/contexts/ProcessingContext'

export function SortableList<T>({
  items,
  id,
  onChange,
  children,
  describe,
}: {
  describe: (item: T) => string
  items: T[]
  id: (item: T) => string
  onChange: (next: T[]) => void
  children: ReactNode
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 175, tolerance: 7 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  )
  const ids = items.map(id)
  const t = useWorkspaceTranslator()
  const name = (key: string | number) =>
    describe(items[ids.indexOf(String(key))])
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{
        screenReaderInstructions: { draggable: t('pdfsDragInstructions') },
        announcements: {
          onDragStart: ({ active }) =>
            t('pdfsDragPickedUp', { filename: name(active.id) }),
          onDragOver: ({ active, over }) =>
            over
              ? t('pdfsDragMoved', {
                  filename: name(active.id),
                  position: ids.indexOf(String(over.id)) + 1,
                })
              : undefined,
          onDragEnd: ({ active, over }) =>
            over
              ? t('pdfsDragDropped', {
                  filename: name(active.id),
                  position: ids.indexOf(String(over.id)) + 1,
                })
              : t('pdfsDragCancelled', { filename: name(active.id) }),
          onDragCancel: ({ active }) =>
            t('pdfsDragCancelled', { filename: name(active.id) }),
        },
      }}
      onDragEnd={({ active, over }) => {
        const from = ids.indexOf(String(active.id))
        const to = over ? ids.indexOf(String(over.id)) : -1
        if (from >= 0 && to >= 0 && from !== to)
          onChange(arrayMove(items, from, to))
      }}
    >
      <SortableContext items={ids} strategy={rectSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  )
}

export function SortableItem({
  id,
  label,
  handle,
  children,
  className,
}: {
  id: string
  label: string
  handle?: ReactNode
  children: ReactNode
  className: string
}) {
  const t = useWorkspaceTranslator()
  const { isProcessing } = useProcessing()
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: isProcessing })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={
        className +
        (isDragging ? ' relative z-10 shadow-raised ring-2 ring-primary' : '')
      }
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        disabled={isProcessing}
        aria-label={t('pdfsDragToReorder', { filename: label })}
        className="relative grid min-h-11 min-w-10 shrink-0 cursor-grab place-items-center rounded-md text-muted-foreground select-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing [-webkit-touch-callout:none]"
      >
        <GripVertical
          className={
            handle
              ? 'absolute start-1 top-1 z-10 size-5 rounded bg-card'
              : 'size-4'
          }
          aria-hidden="true"
        />
        {handle}
      </button>
      {children}
    </li>
  )
}
