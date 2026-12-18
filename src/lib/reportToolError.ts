import { MessageError } from '@/i18n/MessageError'
import { reportError } from './errorReporting'

// Expected input and validation errors stay in the tool's UI.
export function reportToolError(error: unknown) {
  if (!(error instanceof MessageError)) reportError(error, 'processing')
}
