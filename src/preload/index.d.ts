import type { DiaryApi, MenuApi, PusaApi, SetupApi, TalkApi } from '../shared/types'

declare global {
  interface Window {
    pusa: PusaApi
    pusaSetup: SetupApi
    pusaDiary: DiaryApi
    pusaTalk: TalkApi
    pusaMenu: MenuApi
  }
}
