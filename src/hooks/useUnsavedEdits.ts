import { useEffect } from 'react'

// Workspace prefixes of editors holding edits that have not been downloaded.
// Edits outlive their route in workspace state, so the flags do too; they are
// released together with that state by invalidateWorkspaceState.
const unsaved = new Set<string>()
let warning = false

function warn(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}

function syncWarning() {
  const next = unsaved.size > 0
  if (next === warning) return
  warning = next
  if (next) window.addEventListener('beforeunload', warn)
  else window.removeEventListener('beforeunload', warn)
}

/** Whether an editor under this workspace prefix holds undownloaded edits. */
export function hasUnsavedEdits(prefix: string) {
  for (const key of unsaved) if (key.startsWith(prefix)) return true
  return false
}

/** Forget flags whose workspace state was just invalidated. */
export function releaseUnsavedEdits(
  prefixes: readonly string[],
  preserve: readonly string[] = [],
) {
  for (const key of unsaved)
    if (
      !preserve.includes(key) &&
      prefixes.some((prefix) => key.startsWith(prefix))
    )
      unsaved.delete(key)
  syncWarning()
}

/**
 * Marks an editor's workspace (for example `images.crop.`) as holding work
 * people would lose by replacing or clearing the file or closing the tab, so
 * those actions ask first, even after switching to another tool.
 */
export function useUnsavedEdits(workspaceKey: string, active: boolean) {
  useEffect(() => {
    if (active) unsaved.add(workspaceKey)
    else unsaved.delete(workspaceKey)
    syncWarning()
  }, [workspaceKey, active])
}
