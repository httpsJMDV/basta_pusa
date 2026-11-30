# Pusa

A desktop cat with its own mind. It lives on the Windows desktop, walks along the bottom of the
screen, naps, and can be picked up and tossed. Later phases give it an AI soul (Groq), a voice,
skins, and trips to friends' PCs.

## Run it

```bash
npm install
npm run dev      # starts the cat; quit from the tray icon (or right-click the cat)
npm test         # behaviour tests
npm run lint
npm run typecheck
```

## What works (Phase 1)

- One see-through, always-on-top window per monitor. Clicks pass through to your apps except on
  the cat itself (pixel-exact).
- Walks in from the left edge, then wanders, sits, blinks, runs now and then, and naps when tired
  (zzz). Stands on top of the taskbar.
- Drag it: it hangs by the scruff and swings. Let go and it falls, or gets tossed if you flick.
- Click it to wake it up or make it stop walking.
- Tray icon and right-click menu: Come here, Sit, Walk around, Sleep, Hide/Show, Quit.
- Handles monitors being plugged in or out and the taskbar moving.

## What works (Phase 2: reflexes and the cursor)

The cursor is JM. The cat reacts to it instantly, with no AI involved:

- **Watches** the cursor while it moves nearby and turns to face it.
- **Pounces** when the cursor darts past near the bottom of the screen: crouches, wiggles, leaps.
  Catching it makes the cat happy. Not when it is tired, and not again straight away.
- **Rubs** against the cursor when it rests beside the cat.
- **Petting**: glide the cursor over the cat, or click it, and it purrs with hearts.
- **Stats**: hunger, energy and love (affection) change over time and with how it is treated
  (petting and food up; tossing it around down). Saved to `%APPDATA%\Pusa\save.json`; time away
  makes it rested and hungrier.
- **Moods from stats**: loves you a lot → follows you around; feels ignored → sulks with its back
  turned until petted a lot; hungry → fish bubble and comes to ask.
- **Menu** shows the mood and stats, and adds Feed (a bowl appears; it walks over and eats),
  Give a treat, and Play laser (a red dot on the cursor for a minute; it chases and pounces).

## Folders

```text
src/main/          Electron main: overlays, tray, cursor watcher, save file
src/main/body/     the cat's body: moves, reflexes, stats (no Electron, fully tested)
src/preload/       the small API the overlay page gets (window.pusa)
src/renderer/      the overlay page: Pixi draws the cat, effects (zzz, hearts, bubble, bowl,
                   laser), hit testing and stroke detection
src/shared/        types and motion maths used by both sides
pets/cat/          config.json + sprites.png (one folder per pet)
scripts/           make-placeholder-cat.mjs draws the placeholder cat
```

## Using a real sprite pack

1. Put the pack's PNG in `pets/cat/` (or a new folder like `pets/dragon/`).
2. In `config.json`, set `frameWidth`/`frameHeight` to the pack's frame size and point each
   animation at its `row`, `start` column and number of `frames`. If the pack has one PNG per
   animation, give that animation its own `"sheet": "walk.png"`.
3. Set `facing` to the way the art faces. Missing animations fall back (run → walk → sit).

`npm run sprites` redraws the placeholder cat and the tray/app icons.
