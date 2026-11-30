import type { PusaApi } from '../shared/types'

declare global {
  interface Window {
    pusa: PusaApi
  }
}
