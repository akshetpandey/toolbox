/** Drops that a specific drop zone already handled. */
export const handledDrops = new WeakSet<Event>()

// Only the most recently mounted upload receives page-wide drops.
export const pageDropTargets: symbol[] = []

/** Whether a dropped file outside an upload card has somewhere to go. */
export const canDropOnPage = () => pageDropTargets.length > 0
