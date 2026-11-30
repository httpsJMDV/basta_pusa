import type { DiaryApi, PusaApi, SetupApi } from '../shared/types'

declare global {
  interface Window {
    pusa: PusaApi
    pusaSetup: SetupApi
    pusaDiary: DiaryApi
  }
}
