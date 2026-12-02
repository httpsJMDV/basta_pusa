import { useCallback, useEffect, useRef } from 'react'
import { extend, useApplication, useTick } from '@pixi/react'
import { Container, Graphics, Sprite, type Ticker } from 'pixi.js'
import { playSay, setPurring, setVolume } from './meowPlayer'
import type { AnimName, CatState, Point, Prefs, Rect } from '../../shared/types'
import { isMoving, positionAt } from '../../shared/motion'
import { isSkinChoice, resolveSkin, type SkinChoice, type SkinId } from '../../shared/skins'
import { subtract } from '../../shared/rects'
import { SIZES, headOf, pixelScale, resolveAnim, type CatSize } from '../../shared/pet'
import type { FrameSet, LoadedPet } from './pet/loadPet'
import { ThingsView, type ThingTextures } from './things'
import {
  BED_LIFT,
  BedView,
  BowlView,
  FoodBubble,
  LaserDot,
  Particles,
  SpeechBubble,
  heartStyle,
  zzzStyle
} from './effects'

extend({ Container, Sprite })

interface Props {
  /** This window's area on the desktop; the cat's coordinates are desktop-wide. */
  bounds: Rect
  pet: LoadedPet
  /** The same cat in each outfit (classic is `pet`). */
  skins: Partial<Record<SkinId, LoadedPet>>
  /** Pictures of toys, snacks and the bowl; null for a pet pack without them. */
  things: ThingTextures | null
  initial: CatState
}

/** How often stroking is reported to the main process. */
const STROKE_EVERY_MS = 120

interface Effects {
  zzz: Particles
  hearts: Particles
  bubble: FoodBubble
  bowl: BowlView
  things: ThingsView | null
  laser: LaserDot
  speech: SpeechBubble
  bed: BedView
}

/**
 * Draws the cat from the state the main process sends. React renders this once; after that
 * everything happens in the Pixi tick, so nothing re-renders per frame.
 */
export function CatView({ bounds, pet, skins, things, initial }: Props): React.JSX.Element {
  const { app } = useApplication()
  const spriteRef = useRef<Sprite>(null)
  const backRef = useRef<Container>(null)
  const frontRef = useRef<Container>(null)
  /** The cat and its effects, hidden where windows in front of its window cover it. */
  const groupRef = useRef<Container>(null)
  /** Above everything and never hidden: the laser dot follows the cursor. */
  const topRef = useRef<Container>(null)

  // Live values read by the tick. Kept in a ref so updates never cause a React render.
  const live = useRef({
    state: initial,
    cursor: { x: -1e6, y: -1e6 } as Point,
    animName: initial.anim as AnimName,
    animStart: 0, // set on the first tick
    nextBlink: 0,
    blinkUntil: 0,
    interactive: false,
    pointer: '',
    swing: { angle: 0, speed: 0, lastX: 0, vx: 0 },
    stroke: { last: null as Point | null, total: 0, sentAt: 0 },
    fx: null as Effects | null,
    sounds: true,
    /** The windows in front last drawn as a mask, so it is only rebuilt when they change. */
    coverKey: '',
    coverMask: null as Graphics | null,
    /** The look JM picked, and what it is today ('seasonal' changes with the date). */
    skin: 'classic' as SkinChoice,
    drawSkin: 'classic' as SkinId,
    skinCheckedAt: 0,
    quietNights: true,
    /** What we last told the main process is under the cursor. */
    hover: null as 'cat' | number | null,
    size: 'medium' as CatSize,
    /** A quick squash or stretch: 'up' on take-off, 'land' on touching down. */
    squash: { kind: '' as '' | 'up' | 'land', at: 0 },
    /** The last speech bubble that was played out loud, so each one plays once. */
    heardSay: ''
  })

  const frameSet = useCallback(
    (name: AnimName): FrameSet => {
      const worn = skins[live.current.drawSkin] ?? pet
      return worn.anims[resolveAnim(worn.config, name).name]!
    },
    [pet, skins]
  )

  /** Is this point (window coordinates) on a pixel of the cat? */
  const hit = useCallback(
    (x: number, y: number): boolean => {
      const sprite = spriteRef.current
      const L = live.current
      if (!sprite || !sprite.visible) return false
      for (const r of L.state.cover) {
        const lx = r.x - bounds.x
        const ly = r.y - bounds.y
        if (x >= lx && x < lx + r.width && y >= ly && y < ly + r.height) return false
      }
      const set = frameSet(L.animName)
      const mask = set.masks[currentFrame(set, L.animStart)]
      // Back into the art's own pixels, undoing any turn (swinging, or climbing a wall).
      const dx = x - sprite.x
      const dy = y - sprite.y
      const cos = Math.cos(-sprite.rotation)
      const sin = Math.sin(-sprite.rotation)
      const u = Math.floor((dx * cos - dy * sin) / sprite.scale.x + set.anchor[0] * set.width)
      const v = Math.floor((dx * sin + dy * cos) / sprite.scale.y + set.anchor[1] * set.height)
      // One art pixel of slack all round, so the edges are easy to grab.
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const px = u + dx
          const py = v + dy
          if (px >= 0 && py >= 0 && px < set.width && py < set.height && mask[py * set.width + px])
            return true
        }
      return false
    },
    [bounds, frameSet]
  )

  const setInteractive = useCallback((on: boolean): void => {
    const L = live.current
    if (L.interactive === on) return
    L.interactive = on
    window.pusa.setInteractive(on)
  }, [])

  /** Open hand over the cat, closed hand while carrying it. The canvas inherits it. */
  const setPointer = useCallback((style: string): void => {
    const L = live.current
    if (L.pointer === style) return
    L.pointer = style
    document.body.style.cursor = style
  }, [])

  // Messages from the main process.
  useEffect(() => {
    const offState = window.pusa.onCatState((s) => {
      const L = live.current
      if (s.anim !== L.state.anim) {
        L.animName = s.anim
        L.animStart = performance.now()
      }
      const was = L.state.motion
      const now = s.motion
      if (now.kind === 'fall' && now.vy < -100 && was !== now)
        L.squash = { kind: 'up', at: performance.now() }
      else if (was.kind === 'fall' && now.kind !== 'fall' && now.kind !== 'held')
        L.squash = { kind: 'land', at: performance.now() }
      L.state = s
    })
    const offCursor = window.pusa.onCursor((p) => {
      live.current.cursor = p
    })
    const prefs = (p: Prefs): void => {
      const L = live.current
      L.sounds = p.sounds
      L.quietNights = p.quietNights
      setVolume(typeof p.volume === 'number' ? p.volume : 0.7)
      L.size = p.size in SIZES ? p.size : 'medium'
      L.skin = isSkinChoice(p.skin) ? p.skin : 'classic'
      L.skinCheckedAt = 0 // look again now
    }
    void window.pusa.prefs().then(prefs)
    const offPrefs = window.pusa.onPrefs(prefs)
    return () => {
      offState()
      offCursor()
      offPrefs()
    }
  }, [])

  // Right-click on the cat: its menu. (Patting and picking it up are done by the main process
  // from the real mouse button, which is more reliable in a click-through window.)
  useEffect(() => {
    const canvas = app.canvas
    const menu = (e: MouseEvent): void => {
      e.preventDefault()
      if (hit(e.clientX, e.clientY)) window.pusa.showMenu()
    }
    canvas.addEventListener('contextmenu', menu)
    return () => canvas.removeEventListener('contextmenu', menu)
  }, [app, bounds, hit])

  useEffect(() => {
    const back = backRef.current!
    const front = frontRef.current!
    const fx: Effects = {
      bowl: new BowlView(back),
      things: things ? new ThingsView(things, back, front) : null,
      zzz: new Particles(front, zzzStyle),
      hearts: new Particles(front, heartStyle),
      bubble: new FoodBubble(front),
      laser: new LaserDot(topRef.current!),
      speech: new SpeechBubble(front),
      bed: new BedView(back, front)
    }
    const L = live.current
    L.fx = fx
    // The mask lives beside the group it masks; it is only drawn into the stencil.
    const mask = new Graphics()
    const group = groupRef.current!
    group.parent?.addChild(mask)
    L.coverMask = mask
    L.coverKey = ''
    return () => {
      group.setMask({ mask: null })
      mask.destroy()
      L.coverMask = null
      fx.zzz.clear()
      fx.hearts.clear()
      fx.bubble.destroy()
      fx.bowl.destroy()
      fx.things?.destroy()
      fx.laser.destroy()
      fx.speech.destroy()
      fx.bed.destroy()
      L.fx = null
    }
  }, [things])

  const tick = useCallback(
    (ticker: Ticker) => {
      const sprite = spriteRef.current
      const L = live.current
      const fx = L.fx
      if (!sprite || !fx) return
      const now = Date.now()
      const t = performance.now()
      const st = L.state
      if (L.animStart === 0) L.animStart = t
      if (L.nextBlink === 0) L.nextBlink = t + 3000
      const cursorHere = { x: L.cursor.x - bounds.x, y: L.cursor.y - bounds.y }
      const scale = pixelScale(SIZES[L.size], window.devicePixelRatio)

      if (st.hidden) {
        sprite.visible = false
        fx.zzz.clear()
        fx.hearts.clear()
        fx.bubble.update(false, 0, 0, scale, t)
        fx.speech.update(null, 0, 0, t)
        fx.bowl.update(null, bounds, scale)
        fx.things?.update([], null, bounds, scale, now, L.cursor, null)
        fx.bed.update(null, bounds, scale)
        fx.laser.update(false, cursorHere)
        setInteractive(false)
        ticker.maxFPS = 4
        return
      }

      // Windows in front of the one it is on hide those parts of it (it is inside its window).
      const coverKey = st.cover.length > 0 ? JSON.stringify(st.cover) : ''
      if (coverKey !== L.coverKey) {
        L.coverKey = coverKey
        showUncovered(groupRef.current!, L.coverMask, st.cover, bounds)
      }

      // Pick the frame. While sitting it blinks now and then.
      let name: AnimName = st.anim
      if (name === 'sit') {
        if (t > L.nextBlink) {
          L.blinkUntil = t + (st.drowsy ? 450 : 140)
          // Drowsy (low on AI quota): slow, heavy blinks, more often.
          L.nextBlink = t + (st.drowsy ? 1500 + Math.random() * 2000 : 2500 + Math.random() * 4500)
        }
        if (t < L.blinkUntil && pet.anims.blink) name = 'blink'
      }
      // Which look: re-checked every few seconds, so 'seasonal' turns over at midnight.
      if (t - L.skinCheckedAt > 5000) {
        L.drawSkin = resolveSkin(L.skin, new Date())
        L.skinCheckedAt = t
      }
      const set = frameSet(name)
      const drawn = frameSet(L.animName)
      sprite.texture = set.textures[name === L.animName ? currentFrame(set, L.animStart) : 0]
      sprite.anchor.set(set.anchor[0], set.anchor[1])
      const flip = (pet.config.facing === 'right' ? 1 : -1) * st.facing
      // Squash and stretch: taller and thinner leaving the ground, flatter landing.
      const k = Math.max(0, 1 - (t - L.squash.at) / (L.squash.kind === 'land' ? 170 : 130))
      const sy = L.squash.kind === 'up' ? 1 + 0.12 * k : L.squash.kind === 'land' ? 1 - 0.16 * k : 1
      const sx = L.squash.kind === 'up' ? 1 - 0.08 * k : L.squash.kind === 'land' ? 1 + 0.12 * k : 1
      sprite.scale.set(scale * flip * sx, scale * sy)

      const p = positionAt(st.motion, now, L.cursor)
      sprite.position.set(p.x - bounds.x, p.y - bounds.y)
      // Asleep in its bed: sink into the cushion so the front rim covers its bottom.
      if (st.bed && st.anim === 'sleep' && Math.abs(p.x - st.bed.x) < 6)
        sprite.y -= BED_LIFT * scale

      // Held by the scruff: swing like a pendulum when the cursor moves.
      const sw = L.swing
      const dt = Math.min(ticker.deltaMS, 50) / 1000
      if (st.anim === 'dangle') {
        sw.vx += ((L.cursor.x - sw.lastX) / Math.max(dt, 0.001) - sw.vx) * 0.25
        // Cursor moving right leaves the body trailing left, which is a clockwise (+) turn.
        const target = Math.max(-0.7, Math.min(0.7, sw.vx * 0.0007))
        sw.speed += ((target - sw.angle) * 70 - sw.speed * 7) * dt
        sw.angle += sw.speed * dt
      } else {
        sw.angle = 0
        sw.speed = 0
        sw.vx = 0
      }
      sw.lastX = L.cursor.x
      sprite.rotation = sw.angle

      // Only draw when the cat is on (or near) this monitor.
      const w = drawn.width * scale
      const h = drawn.height * scale
      sprite.visible =
        sprite.x > -w &&
        sprite.x < bounds.width + w &&
        sprite.y > -h &&
        sprite.y < bounds.height + h * 2

      // Take the mouse only while it is on the cat (or dragging it); otherwise clicks go through.
      const over = hit(cursorHere.x, cursorHere.y)
      // What is under the cursor: the cat, or a toy JM can pick up.
      const held = st.motion.kind === 'held' || st.items.some((i) => i.motion.kind === 'held')
      const toy = over ? null : (fx.things?.hit(cursorHere.x, cursorHere.y) ?? null)
      const target = over ? 'cat' : toy
      if (target !== L.hover) {
        L.hover = target
        window.pusa.hover(target)
      }
      setInteractive(held || target !== null)
      setPointer(held ? 'grabbing' : target !== null ? 'grab' : '')

      // Stroking: the cursor gliding over the cat with no button pressed.
      const sk = L.stroke
      if (over && !held && sk.last) {
        sk.total += Math.min(200, Math.hypot(L.cursor.x - sk.last.x, L.cursor.y - sk.last.y))
      }
      sk.last = over ? { ...L.cursor } : null
      if (sk.total > 0 && t - sk.sentAt > STROKE_EVERY_MS) {
        window.pusa.stroke(Math.round(sk.total))
        sk.total = 0
        sk.sentAt = t
      }

      // Effects start at the top of the head, wherever this pose has it.
      const [hx, hy] = headOf(pet.config, L.animName)
      const headX = sprite.x + hx * scale * flip
      const headY = sprite.y + hy * scale
      if (sprite.visible && st.anim === 'sleep')
        fx.zzz.emitFrom(headX + scale * flip, headY, scale, t)
      const petted = sprite.visible && (st.anim === 'purr' || st.anim === 'rub')
      if (petted) fx.hearts.emitFrom(headX, headY - 2 * scale, scale, t)
      const hour = new Date(now).getHours()
      const hushed = L.quietNights && (hour >= 22 || hour < 7)
      const loud = L.sounds && !hushed
      setPurring(petted && loud, st.drowsy)
      fx.zzz.update(t)
      fx.hearts.update(t)
      // Speech (cat sounds) wins over the "feed me" bubble when both want the same spot.
      const words = sprite.visible && st.say && now < st.say.until ? st.say.text : null
      // Out loud too, once per bubble, from the monitor the cat is on.
      if (words && st.say) {
        const key = `${st.say.text}|${st.say.until}`
        if (key !== L.heardSay) {
          L.heardSay = key
          if (loud) playSay(words)
        }
      }
      fx.speech.update(words, headX, headY - 3 * scale, t)
      const need = st.need
      const asking =
        !words &&
        sprite.visible &&
        need !== null &&
        (need !== 'food' || (st.anim !== 'sleep' && st.anim !== 'eat'))
      fx.bubble.update(asking, headX, headY - 3 * scale, scale, t, need ?? 'food')
      // Toys, snacks and the bowl (the old drawn bowl only for a pet pack without pictures).
      const mouth = sprite.visible
        ? { x: headX + 3 * scale * flip, y: headY + 12 * scale, flip }
        : null
      if (fx.things)
        fx.things.update(st.items, st.bowl, bounds, scale, now, L.cursor, mouth, st.water)
      else fx.bowl.update(st.bowl, bounds, scale)
      fx.bed.update(st.bed, bounds, scale)
      fx.laser.update(st.laser, cursorHere)

      // Save power: full speed only while something moves on this monitor. Sitting or asleep, its
      // frames change at most 12 times a second, so drawing more often would only use the PC.
      const moving = isMoving(st.motion, now) || held || st.laser
      const effects = fx.zzz.active || fx.hearts.active || fx.bubble.active || fx.speech.active
      ticker.maxFPS = moving ? 60 : !sprite.visible ? 6 : effects ? 20 : 12
    },
    [bounds, frameSet, hit, pet, setInteractive, setPointer]
  )
  useTick(tick)

  return (
    <pixiContainer>
      <pixiContainer ref={groupRef}>
        <pixiContainer ref={backRef} />
        <pixiSprite ref={spriteRef} />
        <pixiContainer ref={frontRef} />
      </pixiContainer>
      <pixiContainer ref={topRef} />
    </pixiContainer>
  )
}

/** Mask the cat's group to this window's area minus the covering windows (none: no mask). */
function showUncovered(group: Container, mask: Graphics | null, cover: Rect[], bounds: Rect): void {
  if (!mask) return
  mask.clear()
  if (cover.length === 0) {
    group.setMask({ mask: null })
    group.visible = true
    return
  }
  const local = cover.map((r) => ({ ...r, x: r.x - bounds.x, y: r.y - bounds.y }))
  const open = subtract({ x: 0, y: 0, width: bounds.width, height: bounds.height }, local)
  // Fully covered: nothing to draw at all.
  group.visible = open.length > 0
  if (open.length === 0) return
  for (const r of open) mask.rect(r.x, r.y, r.width, r.height)
  mask.fill(0xffffff)
  group.setMask({ mask })
}

function currentFrame(set: FrameSet, start: number): number {
  const i = Math.floor(((performance.now() - start) / 1000) * set.fps)
  return set.loop ? i % set.textures.length : Math.min(i, set.textures.length - 1)
}
