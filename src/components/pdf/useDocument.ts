import { useWorkspaceState } from '@/hooks/useWorkspaceState'
import { useRef } from 'react'
import type { PDFPageEdit } from '@/lib/pdf-edit'
import type { PDFFieldValue, PDFMark } from '@/lib/pdf-editor'
import {
  defaultWatermark,
  type Signature,
  type Watermark,
} from '@/lib/pdf-stamp'
import type { PDFRedaction, MarkerStroke } from '@/lib/pdf-privacy'

export type Cover = PDFRedaction | MarkerStroke
export type Item = PDFMark | Signature
export interface Edits {
  pages: PDFPageEdit[] | null
  values: Record<string, PDFFieldValue>
  flatten: boolean
  items: Item[]
  covers: Cover[]
  watermark: Watermark
}
export const original: Edits = {
  pages: null,
  values: {},
  flatten: false,
  items: [],
  covers: [],
  watermark: defaultWatermark,
}
interface History {
  past: Edits[]
  present: Edits
  future: Edits[]
}
export type Change = (patch: Partial<Edits>, group?: string) => void

// Geometry is relative to the original, displayed crop box. Page numbers in
// edits always identify the original sheet, independent of the output order.
export function useDocument() {
  const [history, set] = useWorkspaceState<History>('pdfs.edit.document', {
    past: [],
    present: original,
    future: [],
  })
  const last = useRef<{ group: string | undefined; time: number } | undefined>(
    undefined,
  )
  const change: Change = (patch, group) => {
    const now = Date.now()
    const merge =
      group && last.current?.group === group && now - last.current.time < 700
    last.current = { group, time: now }
    set(({ past, present }) => ({
      past: merge ? past : [...past.slice(-39), present],
      present: { ...present, ...patch },
      future: [],
    }))
  }
  function travel(back: boolean) {
    last.current = undefined
    set(({ past, present, future }) => {
      const from = back ? past : future
      const next = from.at(-1)
      if (!next) return { past, present, future }
      return {
        present: next,
        past: back ? past.slice(0, -1) : [...past, present],
        future: back ? [...future, present] : future.slice(0, -1),
      }
    })
  }
  return {
    edits: history.present,
    change,
    undo: history.past.length ? () => travel(true) : undefined,
    redo: history.future.length ? () => travel(false) : undefined,
  }
}
