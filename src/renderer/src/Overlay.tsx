import { useEffect, useState } from 'react'
import { Application } from '@pixi/react'
import type { CatState, Rect } from '../../shared/types'
import { CatView } from './CatView'
import { loadPetTextures, type LoadedPet } from './pet/loadPet'

interface Ready {
  bounds: Rect
  pet: LoadedPet
  state: CatState
}

/** One of these runs in each monitor's see-through window. */
export function Overlay(): React.JSX.Element | null {
  const [ready, setReady] = useState<Ready | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [bounds, bundle, state] = await Promise.all([
        window.pusa.bounds(),
        window.pusa.loadPet(),
        window.pusa.catState()
      ])
      const pet = await loadPetTextures(bundle)
      if (!cancelled) setReady({ bounds, pet, state })
    })().catch((err) => console.error('Could not load the pet', err))
    return () => {
      cancelled = true
    }
  }, [])

  if (!ready) return null
  return (
    <Application
      resizeTo={window}
      backgroundAlpha={0}
      antialias={false}
      roundPixels
      autoDensity
      resolution={window.devicePixelRatio}
    >
      <CatView bounds={ready.bounds} pet={ready.pet} initial={ready.state} />
    </Application>
  )
}
