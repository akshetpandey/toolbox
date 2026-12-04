import { useEffect } from 'react'

const editors = new Set<symbol>()

/** Whether a mounted editor holds edits that have not been downloaded. */
export function hasUnsavedEdits() {
  return editors.size > 0
}

/**
 * Marks the current editor as holding work people would lose by clearing the
 * file or closing the tab, so those actions ask first.
 */
export function useUnsavedEdits(active: boolean) {
  useEffect(() => {
    if (!active) return
    const id = Symbol('unsaved-edits')
    editors.add(id)
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      editors.delete(id)
      window.removeEventListener('beforeunload', warn)
    }
  }, [active])
}
