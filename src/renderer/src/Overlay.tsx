import { useEffect, useState } from 'react'
import { Application } from '@pixi/react'
import type { CatState, Rect } from '../../shared/types'
import { CatView } from './CatView'
import { loadSounds } from './meowPlayer'
import { isSkinChoice, type SkinId } from '../../shared/skins'
import { loadPetTextures, type LoadedPet } from './pet/loadPet'
import { loadThings, type ThingTextures } from './things'

interface Ready {
  bounds: Rect
  pet: LoadedPet
  skins: Partial<Record<SkinId, LoadedPet>>
  things: ThingTextures | null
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
      // Each outfit is the same sheet drawn differently; load them all up front.
      const skins: Partial<Record<SkinId, LoadedPet>> = { classic: pet }
      for (const [skin, sheet] of Object.entries(bundle.config.skins ?? {}))
        if (isSkinChoice(skin) && skin !== 'seasonal' && bundle.sheets[sheet])
          skins[skin] = await loadPetTextures({ ...bundle, config: { ...bundle.config, sheet } })
      // Sounds load alongside; until they are ready (or if they fail) the made-up ones play.
      loadSounds(bundle).catch((err) => console.warn('Could not load the sounds', err))
      const things = await loadThings(bundle).catch(() => null)
      if (!cancelled) setReady({ bounds, pet, skins, things, state })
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
      <CatView
        bounds={ready.bounds}
        pet={ready.pet}
        skins={ready.skins}
        things={ready.things}
        initial={ready.state}
      />
    </Application>
  )
}
