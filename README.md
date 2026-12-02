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

## What works (Phase 3: the soul)

- **Meet your pet** (first run, or tray → Pet settings…): 11 steps in four sections. Your cat
  (name, boy/girl/rather not say, age, traits and your own description, loves and hates), You
  (what it calls you, what you do on the PC and when, why you want a cat), Behavior (how
  annoying), Mind (Groq keys), then a review. Every answer is required and the main process
  checks them again. The setup can't be skipped: closing it on the first run asks, then quits.
  The big model writes the personality card; when the window closes Pusa lives in the tray only.
- **Diary**: every 3 days the cat writes one paragraph in its own voice (cat sounds in
  _asterisks_) about what it did and what JM did, from a small daily log: pets, meals, tosses,
  cursor catches, laser games, active and late-night hours, top apps by name, moods and notes
  (`%APPDATA%\Pusa\journal.json`). Read it from the tray: Read (name)'s diary.
- **The soul** thinks every ~4 minutes (sooner after being fed, petted, tossed, woken, or when
  JM comes back from a break or ignores it for 45 min). It sends a short report (time, the app in
  front by name only, idle time, stats, recent events, diary) and gets back a mood, a plan of up
  to 5 steps the body can do, a line to say, a private thought and a diary line.
- **Speaks cat only**: speech bubbles are checked; human words are swapped for a meow. Reflex
  meows (petted, tossed, caught the cursor...) are local and free, as often as "how annoying" says.
- **Diary**: dated lines kept in `%APPDATA%\Pusa\soul.json`, folded into 5 lines by the AI when
  it grows past 10, so it remembers JM across days.
- **Two keys, three models**: key 1 then key 2 on `openai/gpt-oss-20b`, then `qwen/qwen3.8-27b`,
  then `openai/gpt-oss-120b`; a rate-limited pool rests until Groq says. Keys from the setup are
  encrypted with Windows' own protection (safeStorage); while developing, `.env` also works.
- No thinking while hidden, locked or asleep. The dev tray has **Think now** and **Write diary
  now**, and the terminal logs every thought.
- Developer switches (dev builds only): `PUSA_USER_DATA=<folder>` runs a separate cat from a
  throwaway folder; `PUSA_OPEN=tour,diary` walks the setup pages with sample answers and opens
  the diary, for checking the windows without clicking.

## What works (Phase 4: quota and sleep)

- **Quota tracking**: every Groq reply carries rate-limit headers; the client keeps what each pool
  (key x model) has left and skips pools it knows are empty without spending a request.
- **Drowsy** when every usable pool reports little left: thoughts come 2.5x less often, slow heavy
  blinks, more yawns and naps.
- **Asleep in bed** when every pool is used up for a minute or more: a cushion bed appears at the
  right edge, the cat walks over and curls up in it (z's), and the mind sleeps until the earliest
  pool frees up. Woken or carried off, it goes back to bed. Food still comes first.
- **Offline** (Groq cannot be reached on any pool): same bed, and the mind checks every 2 minutes.
- **Wake-up**: when a thought gets through again the cat does a play-bow stretch and the bed goes.
- The tray shows the mind: awake (with thoughts left), drowsy, asleep until a time, or offline. The
  diary notes the nights it ran out. Dev tray: **Pretend quota ran out, 2 min**; dev switch
  `PUSA_OPEN=empty` does the same 8 s after start.
- **Look**: the setup and diary windows now use the same design as JM's portfolio: paper with a
  gold hatch, Anton and Archivo, slanted gold panels and tags, square buttons with hard shadows.

## What works (Phase 5: voice)

- **Talk out loud**: press **Ctrl+Alt+M** anywhere. A slim talk bar opens above the cat and
  listens. It stops by itself when you pause (press the hotkey again to stop early, Esc to
  cancel). Groq Whisper (`whisper-large-v3-turbo`, spare `whisper-large-v3`) turns it into text.
  Only the talk bar may use the mic.
- **Type instead**: tray → **Talk to (name)…** opens the same bar with a text box.
- **Commands** (short lines, with or without the cat's name): sit, come here, sleep, roll over,
  dance, go away, eat / food, treat, play, stop, good cat. Whether it obeys depends on mood,
  hunger and how much it likes you. Saying only its name makes it look up and answer.
- **Free talk**: anything else goes to the soul (`openai/gpt-oss-120b`), which answers in cat
  sounds and may act on it. Asleep or offline, it mumbles instead of spending quota.
- **New tricks**: roll over and dance (tray → Tricks too), go away walks it off-screen for a bit.
- **Sounds**: meows, trills, purrs and hisses are made in the browser (no sound files), shaped by
  what the bubble says. Tray → **Sounds** turns them off.
- Talks are counted in the diary and the soul remembers what you said.
- Dev switches: `PUSA_OPEN=talk` opens the bar 9 s after start; `PUSA_USER_DATA=<folder>` runs a
  preview with its own data; `PUSA_QUIT_AFTER=<ms>` makes a preview quit by itself.

## Real cat sounds

`pets/cat/sounds/` holds 21 short recordings of real cats (meows, demanding meows, mews, trills,
purrs, hisses and two purr loops), all CC0, public domain or CC BY. Sources and cuts are in
[pets/cat/sounds/CREDITS.md](pets/cat/sounds/CREDITS.md). `config.json` lists them under
`sounds`, by kind. Each word in a speech bubble plays a random clip of its kind, a little faster
or slower each time, rising at the end for a question; CAPS picks a demanding meow. Stroking the
cat plays a soft purr loop (a sleepier one when drowsy). A kind with no clip falls back to the
made-up Web Audio sound. `voice` in `config.json` plays it higher and quicker (a kitten-like
voice): pitch 1.26, purrs 1.12.

## What works (Phase 6: the free cat)

- **Windows are places**: the visible top edge of any window (with room above it) is a ledge.
  On a walk the cat sometimes jumps up onto one within reach (380 px up, 420 px across), walks
  along it, and hops off the end, landing on whatever is below.
- **Lines inside apps**: every 2.5 s the app looks at the screen the cat is on for long, straight
  horizontal edges (VS Code panel borders, a video's edge, rows of thumbnails) and they become
  ledges too. A line must be there on two looks in a row, so moving video does not count. The
  picture is only searched in memory and dropped; nothing is saved or sent.
- **It lives in its window**: standing on a window that moves, it rides along. If the window is
  closed or minimized, or the line scrolls away, it falls. When another window comes in front,
  the cat is hidden inside its window (the overlays cut it out where windows cover it) and it
  only naps or loafs there. In a browser it stays in its tab: switch tabs and it is gone; come
  back and it is still there. Tabs are told apart by a number made from the title; titles are
  never kept or sent.
- **Mischief** (tray → **Mischief**, on by default): when bored, grumpy or ignored it may swipe
  at the minimize button of the window it is in (a window filling the screen only after 30 s with
  no mouse or keyboard) and bring it back 40-120 s later, or pause the YouTube video it sits in
  (media play/pause key) and play it again 8-25 s later. It cannot close anything: there is no
  code for that.
- **Going up**: it climbs line by line, like stairs: a crouch, a leap, a soft landing (up to
  180 px, about 2.5 times its height; 180 px across). A line a little too high to land on (up
  to 250 px) it leaps at, catches with its front paws, hangs from
  for a moment and pulls itself up onto. If the line is gone by then, it drops.
- **Skins** (menu → **Skin**): Classic, Christmas (Santa hat, scarf), Halloween (black cat, witch
  hat, amber eyes), Valentine's (white cat, pink bow), Summer (sunglasses, flower), or Seasonal,
  which picks by the date (summer is March-May). Each is its own pixel sheet drawn by
  `npm run sprites` and listed under `skins` in `config.json`. Walking has 8 frames, sitting
  sways its tail over 4 and sleeping breathes over 4.
- **Things and food**: menu → Give drops a fish, a mug of coffee, a ball of yarn, a toy mouse or
  a sock from the cursor (or above the cat); it falls onto whatever is below. The cat eats
  fish, bats toys about, carries socks off in its mouth (sometimes as a present for JM), and
  pushes things along a ledge until they go over the edge; a mug that falls far spills. Feed
  offers kibble, fish, tuna, chicken, shrimp or milk (each fills it differently), served in a
  new pixel bowl. Pictures in `pets/cat/items.png` (`npm run sprites`), layout in
  `src/shared/items.ts`.
- **Climbing walls**: the screen look also finds long vertical edges (panel dividers). A line
  too high to jump to, with a wall running up to it, gets climbed paw over paw (seen from behind)
  and pulled over.
- **Achievements**: 20, each earned by the cat itself (petted 100 times, slept 10 hours, climbed
  15 walls, spilled 5 mugs...), each unlocking a skin (Tuxedo, Siamese, Ninja, Astronaut,
  Pirate, Chef, Wizard, Golden...). Kept in `achievements.json` in AppData; a Windows
  notification says when one is earned. List in `src/shared/achievements.ts`.
- **The menu**: its own window in the portfolio style (`src/renderer/src/menu`), from the tray or
  by right-clicking the cat, with a Skins & achievements page showing progress.
- Dev switches: `PUSA_OPEN=things` drops things near the cat 9 s in; `PUSA_OPEN=menu` opens
  the menu and saves a picture of it to `PUSA_MENU_OUT`.
- **Physics**: things bounce (yarn a lot, a fish hardly), then roll or slide to a stop (and off an
  edge); something that lands against another pushes it along; walking past things, the cat may
  kick them. A big fall or a toss makes the cat bounce once, then land in a crouch. Dropped or
  tossed, it twists in the air to land on its feet; hops it means stay upright.
- **Bunny-kicks**: a toy mouse sometimes gets pounced on, hugged and kicked with both back feet.
- **Personality**: the traits, likes and dislikes from setup lean what the body does
  (`src/shared/personality.ts`): lazy naps more, curious explores more, chaotic or "likes
  knocking things over" makes more mischief, clingy follows, shy hides longer, greedy goes for
  food, "dislikes being picked up" minds being carried. The AI already uses every setup answer.
- **Little lives**: sitting about, it grooms, scratches an ear, kneads or loafs (always on a
  warm PC: CPU busy for 30 s); sleepier at night, with the odd 3 a.m. zoomies; a water bowl
  next to its food (and a drink after meals). Break reminders (on if "reminders to rest and
  sleep" was picked in setup): after 50 minutes at the PC without a pause, it comes over with a
  water-glass bubble (after midnight: a moon), until JM steps away. Quiet at night (10 p.m. to
  7 a.m.): no sounds, far fewer meows. Size: small, medium or large (menu).
- **Limits**: too tired (energy under 12), it will not walk, dance, roll or come, and lies down;
  three tricks in a minute and it refuses the fourth; treats are real (they drop in and it
  eats them), at most four in ten minutes; not hungry, it sniffs the bowl and leaves; rolling
  over moves it, and at the end of a ledge it rolls right off; "Come here" climbs up to JM
  when JM is up on something it can reach.
- **Picking it up** is read from the real mouse button in the main process (`src/main/drag.ts`):
  press on the cat and move to carry it, let go to drop or toss it, click to pat it.
- **Trips for mischief**: when it means to knock a window down it sets out for the minimize
  button, hopping up line by line (or climbing) until it is in reach; to bring the window back
  it goes down to the taskbar and paws at it. Only while JM is not typing or using the mouse.
- **Videos**: a playing video is spotted as the big patch of screen that keeps changing between
  looks (`findMovingBox`); its bottom edge becomes a ledge, and the cat goes there and swipes
  the middle of the video to pause it, then again to play it (it never leaves a video paused).
- **Toys in JM's hand**: toys and snacks can be picked up with the mouse and dropped or thrown.
  Dangle one and the cat chases it, crouches, leaps and snatches it (a toy mouse gets
  bunny-kicked, anything else carried off).
- **Hanging** looks like hanging: front legs straight up with the paws on the edge, body
  dangling, back feet paddling. Lines must be clearly visible before it uses them.
- **Squash and stretch** when it leaves the ground and lands; a happy chirp ("brrp!") among
  its sounds.
- **Games are left alone**: a program filling the whole screen that is not an everyday app
  (browsers, VS Code, Office, Discord, Spotify and so on, see `EVERYDAY_APPS`) gets no ledges,
  no line search and no pranks.
- Dev switch `PUSA_DEBUG_LINES=1` logs the lines found on each look.

## What works (settings, hellos and care)

- **App settings** (menu → **App settings**): volume slider (it mews at the new volume), sounds
  and quiet nights, mischief level (**Off / Rare / Normal / Chaos**), break reminders
  (**Off / 30 / 50 / 90 min**), presentations, JM's birthday, Start with Windows, and a link to
  the log folder.
- **Presentations & screen shares** (**Show (name)**, on by default): off, the cat and its
  windows are left out of screen shares, recordings and screenshots (Windows 10 2004 or later),
  and it steps out of sight while a PowerPoint slide show or presenter view, or Google Slides,
  fills the screen, coming back when it ends. Slideshows are never pranked either way.
- **Bring back**: when it has knocked windows down or paused a video, the menu says so with a
  **Bring back** button that puts everything back at once; it then leaves the windows alone for
  20 minutes. Turning mischief off also brings everything back. It never presses play on a
  video JM already started again (the screen look sees it moving).
- **Videos only on YouTube**: the pause trick is only for real YouTube tabs, because the media
  key pauses whatever is playing (Spotify too).
- **Hellos**: the first time JM is at the PC between 5 a.m. and noon it comes over ("good
  morning"); back after 10 minutes or more away, it trots over with a chirp (a sleeping cat
  sleeps on); on JM's birthday, and every year on the day it moved in, it dances, a Windows
  notification says so, and the diary remembers. Never while a game or slideshow is in front.
- **Milestones** in the diary: every achievement on a timeline from the day it moved in, with
  the skin each one unlocked, and the one it is closest to next.
- **Bouncing off the screen's sides**: thrown hard at the side of the screen, the cat (and toys)
  hit it and fly back off at about half the speed.
- **Log**: everything it prints, and any crash, goes to `%APPDATA%\Pusa\logs\pusa.log` (at about
  1 MB it becomes `pusa.old.log`), with a line every hour on how much memory and processor Pusa
  uses. Sitting still it draws 12 frames a second (20 with zzz or hearts, 60 only while moving),
  so it stays light on the PC.

## Download

The installer is on the [Releases page](https://github.com/httpsJMDV/basta_pusa/releases): run
`Pusa-Setup-<version>.exe`. Installed copies update themselves from there.

`Pusa-Setup-<version>.exe` is the installer, not the app: running it again installs again (that
is also how to update by hand). To open the cat, use the **Pusa** shortcut on the desktop or in
the Start menu; with Start with Windows on it opens by itself at sign-in.

**Making a release**: bump `version` in `package.json`, merge, then push a tag:
`git tag v0.2.0 && git push origin v0.2.0`. The Release workflow
(`.github/workflows/release.yml`) runs the tests, builds the installer on Windows and publishes it
with `latest.yml`, which installed apps read to update.

## Installing (Windows)

`npm run build:win` makes `dist/Pusa-Setup-<version>.exe`: a one-click installer for the
current Windows user (no admin). The installed app keeps its data in `%APPDATA%\Pusa`, the
same place as the development version, so the same cat moves in. Close the development
version first: only one Pusa runs per data folder. The installer is not signed, so Windows
SmartScreen may warn the first time (More info → Run anyway). The installed app reads its
Groq keys from setup (saved encrypted), not from `.env`.

- **Start with Windows** (menu → App settings, on by default): the installed app registers itself to open
  at sign-in. The development version never does.
- `pets/` ships next to the app (`resources/pets`), so skins and sounds can be swapped without a
  rebuild; koffi's native part is unpacked from the archive so window reading works.

## Folders

```text
src/main/          Electron main: overlays, tray, cursor watcher, save file, settings, setup window
src/main/body/     the cat's body: moves, reflexes, stats, plan steps (no Electron, fully tested)
src/main/soul/     the mind: Groq client with failover, prompts, plan parsing, cat-speak, diary
src/main/pc/       which app is in front (program name only, via koffi)
src/main/voice/    talking: command parser, obedience, one talk turn, the talk bar window
src/preload/       the small API the overlay page gets (window.pusa)
src/renderer/      the overlay page: Pixi draws the cat, effects (zzz, hearts, bubbles, bowl,
                   laser), hit testing and stroke detection, synthesized meows; setup/ is the
                   Meet your pet window, diary/ the diary, talk/ the talk bar and mic recorder
                   (React + Tailwind)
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
