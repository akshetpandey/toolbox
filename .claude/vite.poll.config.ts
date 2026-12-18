// Local-only dev config: the preview sandbox does not deliver file events.
import { mergeConfig } from 'vite'
import base from '../vite.config.ts'

export default mergeConfig(base, {
  server: { watch: { usePolling: true, interval: 250 } },
})
