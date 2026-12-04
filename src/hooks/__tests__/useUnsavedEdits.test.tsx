import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { hasUnsavedEdits, useUnsavedEdits } from '@/hooks/useUnsavedEdits'
import {
  invalidateWorkspaceState,
  resetWorkspaceState,
} from '@/hooks/useWorkspaceState'

afterEach(() => {
  cleanup()
  resetWorkspaceState()
  vi.restoreAllMocks()
})

const leaving = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

test('edits stay flagged after their editor unmounts, until their workspace is invalidated', () => {
  const crop = renderHook(
    ({ active }) => useUnsavedEdits('images.crop.', active),
    {
      initialProps: { active: true },
    },
  )
  expect(hasUnsavedEdits('images.')).toBe(true)
  expect(hasUnsavedEdits('pdfs.edit.')).toBe(false)

  // Switching to another tool keeps the edits in workspace memory.
  crop.unmount()
  expect(hasUnsavedEdits('images.')).toBe(true)
  expect(leaving()).toBe(true)

  // Invalidating another category, or preserved sources, keeps the flag.
  invalidateWorkspaceState(['pdfs.edit.'])
  invalidateWorkspaceState(['images.'], { preserve: ['images.crop.'] })
  expect(hasUnsavedEdits('images.')).toBe(true)

  invalidateWorkspaceState(['images.', 'result.images.'])
  expect(hasUnsavedEdits('images.')).toBe(false)
  expect(leaving()).toBe(false)
})

test('downloading or undoing the edits clears the flag', () => {
  const redact = renderHook(
    ({ active }) => useUnsavedEdits('pdfs.edit.redact.', active),
    { initialProps: { active: true } },
  )
  expect(hasUnsavedEdits('pdfs.edit.')).toBe(true)
  redact.rerender({ active: false })
  expect(hasUnsavedEdits('pdfs.edit.')).toBe(false)
  expect(leaving()).toBe(false)
})
