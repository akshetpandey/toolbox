import {
  createContext,
  useContext,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Button } from './ui/button'

// Keep the actual controls and handlers in each tool. Only their location changes.
export const WorkspaceSlots = createContext<{
  source: HTMLDivElement | null
  action: HTMLDivElement | null
  stage: HTMLDivElement | null
} | null>(null)

export function WorkspaceAction(props: ComponentProps<typeof Button>) {
  const target = useContext(WorkspaceSlots)?.action
  const button = <Button {...props} />
  return target ? createPortal(button, target) : button
}

export function Preview({ children }: { children: ReactNode }) {
  const slots = useContext(WorkspaceSlots)
  if (!slots) return children
  return slots.stage ? createPortal(children, slots.stage) : null
}
