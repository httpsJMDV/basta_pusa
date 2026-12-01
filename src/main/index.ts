import {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  Notification,
  powerMonitor,
  screen,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent
} from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { electronApp, is } from '@electron-toolkit/utils'
import trayIcon from '../../resources/tray.png?asset'
import appIcon from '../../resources/icon.png?asset'
import type {
  DiaryInfo,
  MeetResult,
  MenuAction,
  MenuCommand,
  MenuData,
  PetProfile,
  Rect,
  SetupInfo,
  SoulCard
} from '../shared/types'
import { profileProblems } from '../shared/petOptions'
import { FOODS, GIVABLE } from '../shared/items'
import { temperOf } from '../shared/personality'
import { SKINS, isSkinChoice } from '../shared/skins'
import { AchievementTracker, loadAchievements, saveAchievements } from './achievements'
import { AppWindow } from './appWindow'
import { Cat, type CursorInfo } from './body/cat'
import { World, type Ledge, type Screen, type Wall, type Win } from './body/world'
import { CursorWatcher } from './cursor'
import { readEnvFile } from './env'
import { Overlays } from './overlays'
import { activeProgram, friendlyAppName } from './pc/activeApp'
import { SteadyLines, findLines, findWalls } from './pc/screenLines'
import {
  EVERYDAY_APPS,
  listWindows,
  minimizeWindow,
  pressPlayPause,
  restoreWindow
} from './pc/windows'
import { loadPet } from './pets'
import { loadStats, saveStats } from './save'
import { Settings, loadJournal, loadMemory, saveJournal, saveMemory } from './settings'
import { AllPoolsBusy, DEFAULT_MODELS, Groq, GroqError, type Models } from './soul/groq'
import { Journal } from './soul/journal'
import { extractJson } from './soul/plan'
import { DEFAULT_PROFILE, cardFromAi, fallbackCard, sanitizeProfile } from './soul/profile'
import { cardMessages, journalMessages } from './soul/prompt'
import { Soul } from './soul/soul'
import { CHATTY } from './soul/speech'
import { createTray, mindLine, updateTooltip, type TrayActions } from './tray'
import { MenuWindow } from './menuWindow'
import { Talk } from './voice/talk'
import { TalkBar } from './voice/talkBar'

/** Talk to the cat from anywhere. "M" for meow; free in VS Code and browsers. */
const HOTKEY = 'Control+Alt+M'
const HOTKEY_LABEL = 'Ctrl+Alt+M'

// Developer only: PUSA_USER_DATA runs a separate cat from a throwaway folder (tests, screenshots).
if (is.dev && process.env.PUSA_USER_DATA) app.setPath('userData', process.env.PUSA_USER_DATA)

// Only one cat at a time: a second launch just quits.
if (!app.requestSingleInstanceLock()) app.quit()
else app.whenReady().then(start)

// The cat lives in the tray: closing every window (or the overlays being rebuilt when monitors
// change) must not quit the app. Only Quit in the menu does.
app.on('window-all-closed', () => {})

function readScreens(): Screen[] {
  return screen.getAllDisplays().map((d) => ({
    id: d.id,
    bounds: d.bounds,
    workArea: d.workArea,
    scaleFactor: d.scaleFactor
  }))
}

type Page = 'index' | 'setup' | 'diary' | 'talk' | 'menu'

/** Shortest line inside a window worth standing on, in DIPs. */
const LINE_MIN = 150

/** Loads a page of the renderer: the dev server while developing, the built file otherwise. */
function loadPage(win: BrowserWindow, page: Page, hash = ''): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (is.dev && devUrl)
    void win.loadURL(page === 'index' ? devUrl : `${devUrl}/${page}.html${hash}`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`))
}

/** A Groq key looks like gsk_ followed by letters and digits. */
function looksLikeKey(k: string): boolean {
  return /^gsk_[A-Za-z0-9]{20,200}$/.test(k)
}

function friendlyError(err: unknown): string {
  if (err instanceof AllPoolsBusy)
    return 'Both keys are resting after too many requests. Wait a minute and try again.'
  if (err instanceof GroqError) {
    if (err.status === 401 || err.status === 403)
      return 'Groq says a key is not valid. Check it on console.groq.com.'
    if (err.status === 429)
      return 'Groq is busy right now (rate limit). Wait a minute and try again.'
    return `Groq had a problem (${err.status}). Try again in a moment.`
  }
  return "Couldn't reach Groq. Check your internet connection and try again."
}

function start(): void {
  electronApp.setAppUserModelId('com.basta.pusa')

  const userData = app.getPath('userData')
  const preload = join(__dirname, '../preload/index.js')
  const pet = loadPet('cat')
  const settings = new Settings(join(userData, 'settings.json'))
  const memoryPath = join(userData, 'soul.json')
  const journalPath = join(userData, 'journal.json')
  // The .env file is only read while developing; the installed app asks in the setup window.
  const env = app.isPackaged ? {} : readEnvFile(join(app.getAppPath(), '.env'))

  const profile = (): PetProfile => settings.profile ?? DEFAULT_PROFILE
  const card = (): SoulCard => settings.card ?? fallbackCard(profile())

  const models: Models = {
    think: env.MODEL_THINK || DEFAULT_MODELS.think,
    talk: env.MODEL_TALK || DEFAULT_MODELS.talk,
    spare: env.MODEL_SPARE || DEFAULT_MODELS.spare,
    hear: env.MODEL_HEAR || DEFAULT_MODELS.hear
  }
  const groqKeys = (): string[] =>
    [
      settings.key('key1') ?? env.GROQ_API_KEY_1 ?? '',
      settings.key('key2') ?? env.GROQ_API_KEY_2 ?? ''
    ].filter((k) => k.trim() !== '')
  let groq = new Groq(groqKeys(), models)

  const world = new World()
  world.setScreens(readScreens(), screen.getPrimaryDisplay().id)
  const overlays = new Overlays(preload, (win) => loadPage(win, 'index'))

  // The cursor is JM: the overlays draw from it and the cat reacts to it every tick.
  let cursorInfo: CursorInfo | null = null
  const cursor = new CursorWatcher(() => screen.getCursorScreenPoint(), {
    move: (p) => overlays.broadcast('cursor', p),
    tick: (info) => {
      cursorInfo = info
      cat.react(info)
    }
  })

  // The diary: a small log of every day, and an entry in the cat's own words every 3 days.
  const journal = new Journal(loadJournal(journalPath), (data) => {
    try {
      saveJournal(journalPath, data)
    } catch (err) {
      console.error('Could not save the diary', err)
    }
  })

  // Achievements: what the cat does by itself earns it new skins. Kept in AppData.
  const achievementsPath = join(userData, 'achievements.json')
  const achievements = new AchievementTracker(
    loadAchievements(achievementsPath),
    (d) => {
      try {
        saveAchievements(achievementsPath, d)
      } catch (err) {
        console.error('Could not save the achievements', err)
      }
    },
    (a) => {
      const name = profile().name
      if (Notification.isSupported())
        new Notification({
          title: `${name} earned "${a.title}"`,
          body: `${a.how}. New skin: ${a.skinLabel} (right-click ${name} → Skin).`,
          icon: appIcon,
          silent: true
        }).show()
      cat.say('mrrrp! ✨')
    }
  )

  // Stats survive restarts; time away makes the cat hungrier and rested.
  const savePath = join(userData, 'save.json')
  const cat = new Cat({
    pet: pet.config,
    world,
    now: Date.now,
    random: Math.random,
    cursor: () => cursor.last(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    emit: (state) => overlays.broadcast('cat:state', state),
    stats: loadStats(savePath, Date.now()),
    chatty: () => CHATTY[profile().annoyance],
    age: () => profile().age,
    temper: () => temperOf(profile()),
    mischief: {
      allowed: () => settings.prefs.mischief,
      idleSeconds: () => powerMonitor.getSystemIdleTime(),
      // Keys pressed lately with the mouse still: JM is typing.
      typing: () => powerMonitor.getSystemIdleTime() < 5 && (cursorInfo?.stillMs ?? 0) > 5000,
      minimize: minimizeWindow,
      restore: restoreWindow,
      playPause: pressPlayPause
    },
    onEvent: (e, detail) => {
      soul.note(e)
      journal.record(e, Date.now())
      achievements.record(e, detail)
    }
  })

  // The mind: thinks every few minutes through Groq and hands the body a plan.
  const soul = new Soul(
    {
      now: Date.now,
      random: Math.random,
      ask: (purpose, messages, maxTokens) =>
        groq.chat(purpose, { messages, json: true, maxTokens }),
      profile,
      card,
      read: () => ({
        idleMin: powerMonitor.getSystemIdleTime() / 60,
        app: friendlyAppName(activeProgram()),
        stats: cat.getStats(),
        doing: cat.doing()
      }),
      onPlan: (plan) => {
        const now = Date.now()
        journal.noteMood(now, plan.mood)
        if (plan.diaryAdd) journal.noteLine(now, plan.diaryAdd)
        cat.takePlan(plan)
      },
      saveMemory: (m) => {
        try {
          saveMemory(memoryPath, m)
        } catch (err) {
          console.error('Could not save the memory', err)
        }
      },
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      intervalMin: () => Number(env.THINK_INTERVAL_MIN) || 4,
      quota: () => groq.status('think'),
      // Out of quota or offline: the cat sleeps in its bed until the mind is back.
      onMind: (state, until) => {
        cat.setMind(state)
        const time = until
          ? new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
          : ''
        if (state === 'asleep')
          journal.noteLine(Date.now(), `Ran out of thoughts and slept in my bed until ${time}.`)
        if (state === 'offline')
          journal.noteLine(Date.now(), 'Could not think (no internet), so I napped in my bed.')
        updateTooltip(tray, actions)
      },
      log: (line) => console.log(line)
    },
    loadMemory(memoryPath)
  )

  const save = (): void => {
    try {
      saveStats(savePath, cat.getStats(), Date.now())
      saveMemory(memoryPath, soul.remembered)
      journal.flush()
    } catch (err) {
      console.error('Could not save the cat', err)
    }
  }

  // ---------- the diary entry, every three days ----------

  let writing = false
  const writeDiary = async (force = false): Promise<void> => {
    const now = Date.now()
    if (writing || !settings.profile || (!force && !journal.isDue(now))) return
    writing = true
    try {
      const { facts } = journal.facts(now)
      const reply = await groq.chat('talk', {
        messages: journalMessages(profile(), card(), facts),
        json: true,
        maxTokens: 1800
      })
      const entry = journal.write(reply, Date.now())
      console.log(entry ? `[diary] wrote "${entry.title}"` : '[diary] the reply was unusable')
      if (entry) diary.send('diary:changed')
    } catch (err) {
      console.log(`[diary] not this time: ${err instanceof Error ? err.message : err}`)
    } finally {
      writing = false
    }
  }

  // ---------- starting: straight away, or after "Meet your pet" on the first run ----------

  let started = false
  let greet = false
  const begin = (): void => {
    if (started) return
    started = true
    journal.adopt(Date.now())
    overlays.build(screen.getAllDisplays())
    cursor.start()
    cat.start()
    soul.start(greet ? 20_000 : 6000)
    if (greet) {
      greet = false
      setTimeout(() => cat.say(card().firstSay), 3500)
    }
  }

  // Meet your pet. On the first run it cannot be skipped: the answers are the cat's soul, so
  // closing the window asks first and then quits (it opens again next time).
  const setup = new AppWindow(
    { title: 'Meet your pet', width: 980, height: 780, resizable: false },
    preload,
    appIcon,
    // Developer only: PUSA_OPEN=tour walks through every page with sample answers.
    (win) =>
      loadPage(win, 'setup', is.dev && process.env.PUSA_OPEN?.includes('tour') ? '#tour' : ''),
    {
      confirmClose: (win) => {
        if (settings.profile) return true // editing: nothing is lost
        const choice = dialog.showMessageBoxSync(win, {
          type: 'question',
          title: 'Leave setup?',
          message: 'Your cat can’t move in until setup is finished.',
          detail: 'If you quit now, Pusa closes and setup starts again next time.',
          buttons: ['Keep going', 'Quit Pusa'],
          defaultId: 0,
          cancelId: 0,
          noLink: true
        })
        if (choice === 1) setImmediate(() => app.quit())
        return choice === 1
      }
    }
  )

  const diary = new AppWindow(
    { title: 'Diary', width: 1040, height: 700, minWidth: 820, minHeight: 560, resizable: true },
    preload,
    appIcon,
    (win) => loadPage(win, 'diary')
  )

  /** Keep the answers and the card; the first diary line is its memory of meeting JM. */
  const adopt = (p: PetProfile, c: SoulCard): void => {
    const isNew = !settings.profile || settings.profile.name !== p.name
    settings.setPet(p, c)
    const memory = soul.remembered
    if (memory.diary.length === 0 && c.firstDiary) {
      const d = new Date()
      memory.diary.push(
        `${d.toLocaleString('en-US', { month: 'short' })} ${d.getDate()}: ${c.firstDiary}`
      )
      saveMemory(memoryPath, memory)
    }
    greet = isNew
    updateTooltip(tray, actions)
  }

  const from =
    (w: AppWindow) =>
    (e: IpcMainInvokeEvent | IpcMainEvent): boolean =>
      e.sender.id === w.webContentsId
  const fromSetup = from(setup)
  const fromDiary = from(diary)

  /** The answers, cleaned and complete; null when something required is missing. */
  const completeProfile = (raw: unknown): PetProfile | null => {
    const p = sanitizeProfile(raw)
    return Object.keys(profileProblems(p)).length === 0 ? p : null
  }

  ipcMain.handle('setup:load', (e): SetupInfo | null => {
    if (!fromSetup(e)) return null
    return {
      profile: settings.profile,
      defaults: DEFAULT_PROFILE,
      card: settings.card,
      keys: {
        key1: settings.hasKey('key1'),
        key2: settings.hasKey('key2'),
        fromEnv: Boolean(env.GROQ_API_KEY_1 || env.GROQ_API_KEY_2)
      }
    }
  })
  ipcMain.handle(
    'setup:meet',
    async (e, rawProfile: unknown, rawKeys: unknown): Promise<MeetResult> => {
      if (!fromSetup(e)) return { ok: false, error: 'Not allowed' }
      const p = completeProfile(rawProfile)
      if (!p) return { ok: false, error: 'Some answers are missing. Go back and fill them in.' }
      const given = (rawKeys ?? {}) as { key1?: unknown; key2?: unknown }
      const keys = {
        key1: typeof given.key1 === 'string' ? given.key1.trim() : '',
        key2: typeof given.key2 === 'string' ? given.key2.trim() : ''
      }
      if ((keys.key1 && !looksLikeKey(keys.key1)) || (keys.key2 && !looksLikeKey(keys.key2)))
        return { ok: false, error: "That doesn't look like a Groq key. They start with gsk_." }
      try {
        settings.setKeys(keys)
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Could not save the keys.' }
      }
      groq = new Groq(groqKeys(), models)
      if (!groq.hasKeys) return { ok: false, error: 'Add at least one Groq key first.' }
      try {
        const reply = await groq.chat('talk', {
          messages: cardMessages(p),
          json: true,
          maxTokens: 1200
        })
        const c = cardFromAi(extractJson(reply), p)
        adopt(p, c)
        return { ok: true, card: c }
      } catch (err) {
        console.error('[setup] soul card failed', err)
        return { ok: false, error: friendlyError(err) }
      }
    }
  )
  ipcMain.handle('setup:basic-card', (e, rawProfile: unknown): SoulCard | null => {
    if (!fromSetup(e)) return null
    const p = completeProfile(rawProfile)
    if (!p) return null
    const c = fallbackCard(p)
    adopt(p, c)
    return c
  })
  ipcMain.handle('setup:keep', (e, rawProfile: unknown): SoulCard | null => {
    if (!fromSetup(e) || !settings.card) return null
    const p = completeProfile(rawProfile)
    if (!p) return null
    const c = settings.card
    adopt(p, c)
    return c
  })
  ipcMain.on('setup:done', (e) => {
    if (!fromSetup(e) || !settings.profile) return
    setup.close() // the window goes; Pusa carries on in the tray
    if (!started) begin()
    else if (greet) {
      greet = false
      cat.say(card().firstSay)
    }
  })
  ipcMain.on('setup:open-groq', (e) => {
    if (fromSetup(e)) void shell.openExternal('https://console.groq.com/keys')
  })

  ipcMain.handle('diary:load', (e): DiaryInfo | null => {
    if (!fromDiary(e)) return null
    return {
      name: profile().name,
      entries: journal.entries(),
      adoptedAt: journal.snapshot.adoptedAt,
      nextAt: journal.nextAt()
    }
  })

  // ---------- talking to it (voice or typing) ----------

  const talkBar = new TalkBar(preload, (win) => loadPage(win, 'talk'))
  // The microphone (and nothing else) is allowed, and only for the talk bar.
  const micOnlyForTalkBar = (wc: Electron.WebContents | null, permission: string): boolean =>
    permission === 'media' && wc !== null && wc.id === talkBar.webContentsId
  session.defaultSession.setPermissionRequestHandler((wc, permission, allow) =>
    allow(micOnlyForTalkBar(wc, permission))
  )
  session.defaultSession.setPermissionCheckHandler((wc, permission) =>
    micOnlyForTalkBar(wc, permission)
  )

  const talk = new Talk({
    petName: () => profile().name,
    // The names help Whisper spell them.
    transcribe: (audio, mime) =>
      groq.transcribe(audio, mime, `${profile().name}, ${profile().callsMe}`),
    feelings: () => ({
      stats: cat.getStats(),
      mood: cat.mood(),
      asleep: cat.currentMode === 'sleep'
    }),
    mindAwake: () => ['awake', 'drowsy'].includes(soul.mindState.state),
    command: (c) => cat.command(c),
    laserOn: () => cat.current.laser,
    saying: () => cat.current.say?.text ?? '',
    say: (t) => cat.say(t),
    takePlan: (p) => cat.takePlan(p),
    chat: (said) => soul.chat(said),
    heard: (said) => {
      achievements.record('talked')
      soul.heard(said)
      journal.record('talked', Date.now())
    },
    random: Math.random,
    show: (s) => talkBar.state(s)
  })

  /** Opens the talk bar just above the cat's head. */
  const openTalk = (mode: 'listen' | 'type'): void => {
    if (!settings.profile || !started || cat.current.hidden) return
    const p = cat.position()
    const head = p.y - pet.config.frameHeight * pet.config.scale
    talkBar.open({ mode, name: profile().name, hotkey: HOTKEY_LABEL }, { x: p.x, y: head })
  }
  const onHotkey = (): void => {
    if (talkBar.isListening) talkBar.stopListening()
    else openTalk('listen')
  }
  if (!globalShortcut.register(HOTKEY, onHotkey))
    console.log(`[talk] ${HOTKEY_LABEL} is taken by another app; use the menu to talk`)

  const fromTalk = (e: IpcMainEvent): boolean => e.sender.id === talkBar.webContentsId
  ipcMain.on('talk:text', (e, text: unknown) => {
    if (fromTalk(e) && typeof text === 'string') void talk.fromText(text)
  })
  ipcMain.on('talk:audio', (e, audio: unknown, mime: unknown) => {
    if (!fromTalk(e)) return
    talkBar.doneListening()
    const ok =
      audio instanceof Uint8Array &&
      audio.length > 0 &&
      audio.length < 5_000_000 &&
      typeof mime === 'string' &&
      /^audio\/(webm|ogg|wav)/.test(mime)
    if (ok) void talk.fromAudio(audio, mime)
    else talkBar.state({ phase: 'error', message: 'That recording could not be used.' })
  })
  ipcMain.on('talk:nothing', (e, reason: unknown) => {
    if (!fromTalk(e)) return
    talkBar.doneListening()
    if (reason === 'cancel') talkBar.hide()
    else if (reason === 'mic-error')
      talkBar.state({
        phase: 'error',
        message: 'No microphone. Check Windows Settings > Privacy > Microphone, or type instead.'
      })
    else
      talkBar.state({ phase: 'error', message: "Didn't hear anything. Try again a little closer." })
  })
  ipcMain.on('talk:close', (e) => {
    if (fromTalk(e)) talkBar.hide()
  })

  // Preferences the overlays need (sounds on or off).
  ipcMain.handle('prefs:get', () => settings.prefs)
  const setSounds = (on: boolean): void => {
    settings.setPrefs({ sounds: on })
    overlays.broadcast('prefs', settings.prefs)
  }

  // ---------- tray and the overlays' requests ----------

  const actions: TrayActions = {
    petName: () => profile().name,
    status: () => ({
      mood: cat.mood(),
      stats: cat.getStats(),
      laser: cat.current.laser,
      hidden: cat.current.hidden
    }),
    command: (c) => cat.command(c),
    feedWith: (food) => cat.feedWith(food),
    // From the cursor if it is near the cat (right-clicked on it), else just above the cat.
    give: (kind) => {
      const c = cursor.last()
      const p = cat.position()
      const near = Math.hypot(c.x - p.x, c.y - p.y) < 400
      cat.give(kind, near ? c : { x: p.x + 70, y: p.y - 160 })
    },
    setHidden: (hidden) => {
      cat.setHidden(hidden)
      overlays.setVisible(!hidden)
      soul.setPaused(hidden)
    },
    openSetup: () => setup.open(settings.profile ? 'Pet settings' : 'Meet your pet'),
    openDiary: () => diary.open(`${profile().name}'s diary`),
    talk: () => openTalk('type'),
    hotkey: HOTKEY_LABEL,
    sounds: () => settings.prefs.sounds,
    setSounds,
    mischief: () => settings.prefs.mischief,
    setMischief: (on) => settings.setPrefs({ mischief: on }),
    startWithWindows: () => settings.prefs.startWithWindows,
    setStartWithWindows: (on) => {
      settings.setPrefs({ startWithWindows: on })
      applyStartup()
    },
    skin: () => settings.prefs.skin,
    achievements: () => achievements.get(),
    setSkin: (skin) => {
      // A skin it has not earned yet stays locked.
      const info = SKINS.find((s) => s.id === skin)
      if (!info || (info.achievement && !achievements.get().earned[info.achievement])) return
      settings.setPrefs({ skin })
      overlays.broadcast('prefs', settings.prefs)
    },
    hasProfile: () => settings.profile !== null,
    mind: () => ({ ...soul.mindState, requestsLeft: groq.status('think').requestsLeft }),
    thinkNow: is.dev ? () => void soul.thinkNow() : undefined,
    // Developer only: pretend every key is used up for 2 minutes, to see the bed and the wake-up.
    simulateEmpty: is.dev
      ? () => {
          groq.simulateEmpty(2 * 60_000)
          void soul.thinkNow()
        }
      : undefined,
    writeDiaryNow: is.dev ? () => void writeDiary(true) : undefined,
    openDevTools: is.dev ? () => overlays.openDevTools() : undefined,
    quit: () => app.quit()
  }
  // Start with Windows: only for the installed app (in development it would register
  // electron.exe itself). Applied at every start, so it follows the menu switch.
  const applyStartup = (): void => {
    if (!app.isPackaged) return
    app.setLoginItemSettings({ openAtLogin: settings.prefs.startWithWindows })
  }
  applyStartup()

  // The cat's menu: its own window in the app's style, opened at the cursor.
  const menu = new MenuWindow(preload, (win) => loadPage(win, 'menu'))
  const openMenu = (): void => menu.open(screen.getCursorScreenPoint())
  const fromMenu = (e: IpcMainEvent | IpcMainInvokeEvent): boolean =>
    e.sender.id === menu.webContentsId
  ipcMain.handle('menu:data', (e): MenuData | null => {
    if (!fromMenu(e)) return null
    const { mood, stats, laser, hidden } = actions.status()
    return {
      name: actions.petName(),
      mood,
      stats,
      mind: mindLine(actions.mind()),
      hotkey: actions.hotkey,
      laser,
      hidden,
      sounds: actions.sounds(),
      mischief: actions.mischief(),
      skin: actions.skin(),
      startWithWindows: actions.startWithWindows(),
      hasProfile: actions.hasProfile(),
      dev: is.dev,
      achievements: actions.achievements()
    }
  })
  ipcMain.on('menu:size', (e, height: unknown) => {
    if (fromMenu(e) && typeof height === 'number' && Number.isFinite(height)) menu.size(height)
  })
  ipcMain.on('menu:close', (e) => {
    if (fromMenu(e)) menu.hide()
  })
  const COMMANDS: MenuCommand[] = [
    'come',
    'treat',
    'laser',
    'sit',
    'walk',
    'sleep',
    'roll',
    'dance',
    'away',
    'feed'
  ]
  ipcMain.on('menu:act', (e, a: MenuAction) => {
    if (!fromMenu(e) || !a || typeof a !== 'object') return
    // Settings stay open to show the change; everything else closes the menu.
    if (!['sounds', 'mischief', 'hidden', 'skin', 'startup'].includes(a.do)) menu.hide()
    switch (a.do) {
      case 'talk':
        return actions.talk()
      case 'command':
        if (COMMANDS.includes(a.command)) actions.command(a.command)
        return
      case 'feed':
        if ((FOODS as readonly string[]).includes(a.food)) actions.feedWith(a.food)
        return
      case 'give':
        if (GIVABLE.some((g) => g.kind === a.kind)) actions.give(a.kind)
        return
      case 'skin':
        if (isSkinChoice(a.skin)) actions.setSkin(a.skin)
        return
      case 'hidden':
        return actions.setHidden(a.on === true)
      case 'sounds':
        return actions.setSounds(a.on === true)
      case 'mischief':
        return actions.setMischief(a.on === true)
      case 'startup':
        return actions.setStartWithWindows(a.on === true)
      case 'diary':
        return actions.openDiary()
      case 'setup':
        return actions.openSetup()
      case 'think':
        return actions.thinkNow?.()
      case 'writeDiary':
        return actions.writeDiaryNow?.()
      case 'empty':
        return actions.simulateEmpty?.()
      case 'devtools':
        return actions.openDevTools?.()
      case 'quit':
        return actions.quit()
    }
  })

  const tray = createTray(trayIcon, actions, openMenu)

  ipcMain.handle('overlay:bounds', (e) => overlays.boundsFor(e.sender))
  ipcMain.handle('pet:load', () => pet)
  ipcMain.handle('cat:get', () => cat.current)
  ipcMain.on('overlay:interactive', (e, on: boolean) =>
    overlays.setInteractive(e.sender, on === true)
  )
  ipcMain.on('cat:grab', () => cat.grab())
  ipcMain.on('cat:release', () => cat.release(cursor.velocity()))
  ipcMain.on('cat:click', () => cat.click())
  ipcMain.on('cat:stroke', (_, distance: number) => {
    if (typeof distance === 'number' && Number.isFinite(distance))
      cat.stroke(Math.min(Math.max(distance, 0), 2000))
  })
  ipcMain.on('menu:show', () => openMenu())

  // ---------- the PC around it ----------

  const minute = setInterval(() => {
    if (started && cat.currentMode === 'sleep') achievements.addSleep(1)
    // The diary counts JM's active minutes and which app had them (by name only).
    if (started) {
      const idleMin = powerMonitor.getSystemIdleTime() / 60
      journal.sampleMinute(Date.now(), friendlyAppName(activeProgram()), idleMin)
    }
    save()
    updateTooltip(tray, actions)
  }, 60_000)
  const diaryCheck = setInterval(() => void writeDiary(), 30 * 60_000)
  setTimeout(() => void writeDiary(), 2 * 60_000)
  // JM coming back after a break, or ignoring the cat, wakes the soul early.
  const watchIdle = setInterval(() => soul.observe(powerMonitor.getSystemIdleTime() / 60), 30_000)
  // No thinking while the PC is locked or asleep: nobody is there to see it.
  const awake = (on: boolean): void => soul.setPaused(!on || cat.current.hidden || !started)
  powerMonitor.on('lock-screen', () => awake(false))
  powerMonitor.on('suspend', () => awake(false))
  powerMonitor.on('unlock-screen', () => awake(true))
  powerMonitor.on('resume', () => awake(true))

  // Monitors plugged in or out, scaling changed, taskbar moved.
  let layout = JSON.stringify(readScreens().map((s) => s.bounds))
  let pending: ReturnType<typeof setTimeout> | null = null
  const screensChanged = (): void => {
    if (pending) clearTimeout(pending)
    pending = setTimeout(() => {
      const screens = readScreens()
      world.setScreens(screens, screen.getPrimaryDisplay().id)
      const next = JSON.stringify(screens.map((s) => s.bounds))
      if (next !== layout && started) overlays.build(screen.getAllDisplays())
      layout = next
      cat.screensChanged()
    }, 400)
  }
  screen.on('display-added', screensChanged)
  screen.on('display-removed', screensChanged)
  screen.on('display-metrics-changed', screensChanged)

  // The app windows, front to back: the cat walks on them, rides them, falls off and hides in
  // them. Read a few times a second; the cat only hears about it when something changed.
  let windowsKey = ''
  const readWindows = (): Win[] =>
    listWindows(process.pid).map((w, z) => {
      const r = screen.screenToDipRect(null, w.rect)
      const rect = {
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height)
      }
      const b = screen.getDisplayMatching(rect).bounds
      const full =
        Math.abs(rect.x - b.x) <= 2 &&
        Math.abs(rect.y - b.y) <= 2 &&
        Math.abs(rect.width - b.width) <= 4 &&
        Math.abs(rect.height - b.height) <= 4
      const busy = full && !EVERYDAY_APPS.has(w.program)
      return { id: w.id, z, rect, tab: w.tab, browser: w.browser, youtube: w.youtube, full, busy }
    })
  const watchWindows = setInterval(() => {
    if (!started) return
    let wins: Win[]
    try {
      wins = readWindows()
    } catch {
      return
    }
    const key = JSON.stringify(wins)
    if (key === windowsKey) return
    windowsKey = key
    cat.surfacesChanged(world.setWindows(wins))
  }, 180)

  // Lines inside windows (panel borders, a video's edge, rows of thumbnails): every few seconds
  // a look at the screen the cat is on. The picture is only searched for long straight edges in
  // memory, then dropped. A line counts once it is there on two looks in a row.
  const steady = new SteadyLines()
  const steadyWalls = new SteadyLines() // walls, kept as lines on their side
  let scanning = false
  let scanDisplay = -1
  const scanLines = async (): Promise<void> => {
    if (!started || scanning || cat.current.hidden) return
    if (powerMonitor.getSystemIdleTime() > 120) return // JM away: nothing is changing on screen
    if (world.windows()[0]?.busy) return steady.reset() // a game in front: leave it alone
    scanning = true
    try {
      const p = cat.position()
      const d = screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) })
      if (d.id !== scanDisplay) {
        steady.reset()
        scanDisplay = d.id
      }
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.round(d.bounds.width * d.scaleFactor),
          height: Math.round(d.bounds.height * d.scaleFactor)
        }
      })
      const src =
        sources.find((s) => s.display_id === String(d.id)) ??
        (sources.length === 1 ? sources[0] : undefined)
      if (!src || src.thumbnail.isEmpty()) return
      const { width, height } = src.thumbnail.getSize()
      const k = width / d.bounds.width // bitmap pixels per DIP
      const toPx = (r: Rect): Rect => ({
        x: (r.x - d.bounds.x) * k,
        y: (r.y - d.bounds.y) * k,
        width: r.width * k,
        height: r.height * k
      })
      // Not the cat itself (and its bubbles), nor this app's own windows.
      const ignore = [
        { x: p.x - 140, y: p.y - 180, width: 280, height: 188 },
        ...BrowserWindow.getAllWindows()
          .filter((w) => !w.isDestroyed() && w.isVisible() && !overlays.owns(w))
          .map((w) => w.getBounds())
      ].map(toPx)
      const bitmap = { data: src.thumbnail.toBitmap(), width, height }
      const found = steady.update(findLines(bitmap, { minLength: LINE_MIN * k, ignore }))
      const ledges: Ledge[] = []
      for (const l of found) {
        const y = l.y / k + d.bounds.y
        const x0 = l.x0 / k + d.bounds.x
        const x1 = l.x1 / k + d.bounds.x
        const mid = (x0 + x1) / 2
        // It belongs to the window it is drawn in, and only stays inside that window.
        const w = world.windowAt({ x: mid, y: y - 4 })
        if (!w || world.windowAt({ x: mid, y: y + 4 })?.id !== w.id) continue
        const a = Math.max(x0, w.rect.x)
        const b = Math.min(x1, w.rect.x + w.rect.width)
        const room = y - 90 >= d.workArea.y && y <= d.workArea.y + d.workArea.height - 24
        if (b - a < LINE_MIN || !room) continue
        ledges.push({
          win: w.id,
          kind: 'line',
          x0: a,
          x1: b,
          y,
          tab: w.browser ? w.tab : undefined
        })
      }
      world.setLines(ledges, d.bounds)
      // Walls to climb: long vertical edges inside a window.
      const walls: Wall[] = []
      const upright = steadyWalls.update(
        findWalls(bitmap, { minLength: LINE_MIN * k, ignore }).map((w) => ({
          x0: w.y0,
          x1: w.y1,
          y: w.x
        }))
      )
      for (const w of upright) {
        const x = w.y / k + d.bounds.x
        const y0 = w.x0 / k + d.bounds.y
        const y1 = w.x1 / k + d.bounds.y
        const mid = (y0 + y1) / 2
        const win = world.windowAt({ x: x - 4, y: mid })
        if (win && world.windowAt({ x: x + 4, y: mid })?.id === win.id)
          walls.push({
            win: win.id,
            x,
            y0: Math.max(y0, win.rect.y),
            y1: Math.min(y1, win.rect.y + win.rect.height)
          })
      }
      world.setWalls(walls)
      if (is.dev && process.env.PUSA_DEBUG_LINES)
        console.log(
          `[lines] ${found.length} steady, ${ledges.length} usable:`,
          ledges
            .map((l) => `y${Math.round(l.y)} x${Math.round(l.x0)}-${Math.round(l.x1)}`)
            .join(' ')
        )
      cat.surfacesChanged(new Map())
    } catch (err) {
      console.warn('[lines] could not look at the screen', err)
    } finally {
      scanning = false
    }
  }
  const watchLines = setInterval(() => void scanLines(), 2500)

  // First run: meet the pet before it moves in. After that it just walks in.
  if (settings.profile) begin()
  else setup.open()
  // Developer shortcuts: PUSA_OPEN=setup,diary opens those windows at start; empty pretends the
  // quota ran out 8 s in (the bed and the wake-up).
  if (is.dev) {
    const open = (process.env.PUSA_OPEN ?? '').split(',')
    if (open.includes('setup') && settings.profile) actions.openSetup()
    if (open.includes('diary')) actions.openDiary()
    if (open.includes('talk')) setTimeout(() => openTalk('type'), 9000)
    // menu: opens the menu and saves a picture of it to PUSA_MENU_OUT.
    if (open.includes('menu'))
      setTimeout(() => {
        menu.open({ x: 400, y: 120 })
        setTimeout(async () => {
          const image = await menu.capture()
          const out = process.env.PUSA_MENU_OUT
          if (image && out) writeFileSync(out, image.toPNG())
          console.log('[dev] menu saved', out ?? '(set PUSA_MENU_OUT)')
        }, 1500)
      }, 9000)
    // things: a fish, a mug and a ball of yarn dropped near the cat, and tuna in its bowl.
    if (open.includes('things'))
      setTimeout(() => {
        const p = cat.position()
        cat.give('fish', { x: p.x - 90, y: p.y - 200 })
        cat.give('coffee', { x: p.x + 110, y: p.y - 260 })
        cat.give('yarn', { x: p.x + 200, y: p.y - 150 })
        cat.feedWith('tuna')
      }, 9000)
    // A preview quits by itself after this many ms, so closing it never touches JM's own cat.
    const quitAfter = Number(process.env.PUSA_QUIT_AFTER)
    if (quitAfter > 0) setTimeout(() => app.quit(), quitAfter)
    if (open.includes('empty') && settings.profile)
      setTimeout(() => actions.simulateEmpty?.(), 8000)
  }

  app.on('before-quit', () => {
    clearInterval(minute)
    clearInterval(diaryCheck)
    clearInterval(watchIdle)
    clearInterval(watchWindows)
    clearInterval(watchLines)
    cursor.stop()
    save()
    journal.flush(true)
    globalShortcut.unregisterAll()
    talkBar.destroy()
    menu.destroy()
    overlays.closeAll()
  })
}
