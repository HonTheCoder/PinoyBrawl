import { hasBoard, type DuelSound } from '../rendering/DuelSound.ts'
import { levels, type Difficulty } from '../combat/Difficulty.ts'
import './menu.css'
import { DEFAULT_FIGHT_KEYS } from '../input/PlaygroundInput.ts'
import type { FightKeys } from '../input/PlaygroundInput.ts'

export type Quality = 'Auto' | 'Low' | 'High'
export type Settings = { difficulty: Difficulty; sensitivity: number; invertY: boolean; voices: boolean; quality: Quality; keys: FightKeys }
const storageKey = 'pinoy-brawl.settings.1'

export function readSettings(): Settings {
  const result: Settings = { difficulty: 'Normal', sensitivity: 1, invertY: false, voices: true, quality: 'Auto', keys: { ...DEFAULT_FIGHT_KEYS } }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    if (Number.isFinite(saved.sensitivity)) result.sensitivity = Math.max(0.3, Math.min(2, saved.sensitivity))
    const bindings = Object.keys(result.keys) as (keyof FightKeys)[]
    // Keep existing letter assignments when replacing legacy Ctrl shortcuts.
    const used = new Set<string>()
    const missing = bindings.filter(k => {
      const code = saved.keys?.[k]
      if (!validKey(code) || used.has(code)) return true
      result.keys[k] = code
      used.add(code)
      return false
    })
    for (const k of missing) {
      const code = [DEFAULT_FIGHT_KEYS[k], ...Object.values(DEFAULT_FIGHT_KEYS)].find(c => !used.has(c))!
      result.keys[k] = code
      used.add(code)
    }
    if (levels.includes(saved.difficulty)) result.difficulty = saved.difficulty
    result.invertY = saved.invertY === true
    result.voices = saved.voices !== false
    if (saved.quality === 'Low' || saved.quality === 'High') result.quality = saved.quality
  } catch { /* Use session defaults if storage is unavailable. */ }
  return result
}

function validKey(key: string) {
  return typeof key === 'string' && /^Key[BCEGHIJKLMNOPQRTUVXYZ]$/.test(key)
}

export function keyLabel(key: string) {
  return key.replace('Key', '')
}

const play = '<path d="M5 2v20l16-10z"/>'
const gear = '<path fill-rule="evenodd" d="M9 1h6l.6 3 2 .9 2.7-1.3 3 5-2.5 1.9v3l2.5 1.9-3 5-2.7-1.3-2 .9-.6 3H9l-.6-3-2-.9-2.7 1.3-3-5 2.5-1.9v-3L.7 8.6l3-5 2.7 1.3 2-.9ZM16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0"/>'
const icon = (path: string) => `<svg aria-hidden="true" viewBox="0 0 24 24">${path}</svg>`

// Keep the arena and its GPU resources resident through pause and title transitions.
export class MainMenu {
  readonly settings = readSettings()
  readonly root: HTMLElement
  readonly button: HTMLButtonElement
  private readonly notice: HTMLElement
  private readonly label: HTMLElement
  private readonly back: HTMLButtonElement
  private readonly dialog: HTMLDialogElement
  private started = false
  private dirty = true
  get title() { return !this.started }
  get paused() { return this.started && !this.root.hidden }

  constructor(container: HTMLElement, signal: AbortSignal) {
    const root = this.root = document.createElement('section')
    root.className = 'brawl-menu'
    root.innerHTML = `
      <div class="menu-art" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="menu-stack">
        <h1><img src="/brawl-title.svg" alt="Pinoy Brawl"></h1>
        <div class="menu-buttons">
          <button class="action primary" disabled>${icon(play)}<span>Play</span><small class="cpu-mode" aria-hidden="true"></small></button>
          <button class="action configure">${icon(gear)}<span>Settings</span></button>
          <div class="decision" hidden role="status">
            <small></small><h2 class="round-result"></h2><b></b>
            <dl><div><dt>Elims</dt><dd></dd></div><div><dt>Grabs</dt><dd></dd></div><div><dt>Time</dt><dd></dd></div></dl>
          </div>
          <button class="back-title" hidden>Return to main menu</button>
          <p role="status">Loading Bulalo Breakdown…</p>
        </div>
      </div>
      <div class="arena-stamp">${icon('<path fill-rule="evenodd" d="M12 24Q3 14 3 9a9 9 0 1 1 18 0q0 5-9 15M15 9a3 3 0 1 0-6 0 3 3 0 1 0 6 0"/>')}Bulalo Breakdown</div>
      <dialog aria-labelledby="settings-title">
        <form method="dialog">
          <header><h2 id="settings-title">Settings</h2><button aria-label="Close settings">×</button></header>
          <div class="settings-options">
            <div>
              <label>Mouse sensitivity <output></output><input type="range" min="30" max="200" step="5"></label>
              <label>Invert camera Y<input type="checkbox" name="invert"></label>
              <label>Voices &amp; meme clips<input type="checkbox" name="voices"></label>
              ${hasBoard ? '<div class="test-line"><span>Local clips · Adult language</span><button type="button" class="sound-test">Test voice</button></div>' : ''}
            </div>
            <div>
              <fieldset class="cpu-choice"><legend>Solo CPU</legend>
                ${levels.map(level => '<button type="button" data-level="' + level + '">' + level + '</button>').join('')}
              </fieldset>
              <label>Graphics<select><option>Auto</option><option>Low</option><option>High</option></select></label>
              ${document.fullscreenEnabled ? '<label>Fullscreen<input type="checkbox" name="screen"></label>' : ''}
            </div>
          </div>
          <details><summary>Controls</summary>
            <dl>
              <dt>WASD</dt><dd>Move or swing</dd>
              <dt>Shift / Space</dt><dd>Sprint / Jump</dd>
              <dt>Mouse</dt><dd>Look and aim</dd>
              <dt>Hold LMB / RMB</dt><dd>Left / right grip</dd>
              <dt>Shift + drag ↓ / ↑</dt><dd>Pull up / lower while anchored</dd>
              <dt>Tap F</dt><dd>Pick up or drop</dd>
              <dt>Hold F</dt><dd>Charge, release to throw</dd>
              <dt>Both grips</dt><dd>Lift, then release both to toss</dd>
              <dt>Esc</dt><dd>Pause and release grips</dd>
              <dt>1 / 2 / 3</dt><dd>After elimination · Cinematic, Follow or Free</dd>
              <dt>← / →</dt><dd>Follow another survivor</dd>
            </dl>
            <p>Choose an action, then press an unused letter. WASD and F are reserved.</p>
            <div class="bindings"></div>
          </details>
          <small role="status"></small>
          <button class="action primary"><span>Done</span></button>
        </form>
      </dialog>`
    container.append(root)
    this.notice = root.querySelector('p')!
    this.button = root.querySelector('button')!
    this.label = this.button.querySelector('span')!
    this.back = root.querySelector('.back-title')!
    this.dialog = root.querySelector('dialog')!
    const options = { signal }
    const configure = root.querySelector<HTMLButtonElement>('.configure')!
    configure.addEventListener('click', () => this.dialog.showModal(), options)
    const range = root.querySelector('input')!
    const output = root.querySelector('output')!
    const invert = root.querySelector<HTMLInputElement>('[name=invert]')!
    const voices = root.querySelector<HTMLInputElement>('[name=voices]')!
    const select = root.querySelector('select')!
    const status = this.dialog.querySelector('small')!
    const choices = root.querySelectorAll<HTMLButtonElement>('[data-level]')
    const updateLevel = () => {
      for (const b of choices) b.setAttribute('aria-pressed', String(this.settings.difficulty === b.dataset.level))
      root.querySelector('.cpu-mode')!.textContent = this.settings.difficulty
    }
    for (const b of choices) b.onclick = () => {
      this.settings.difficulty = b.dataset.level as Difficulty
      updateLevel()
      this.dialog.dispatchEvent(new Event('input'))
    }
    updateLevel()
    const bindings = root.querySelector('.bindings')!
    const labels = { left: 'Left strike', right: 'Right strike', brace: 'Brace', recover: 'Get up', dodge: 'Dodge' }
    for (const key of Object.keys(labels) as (keyof FightKeys)[]) {
      const button = document.createElement('button')
      button.type = 'button'
      const update = () => { button.textContent = labels[key] + ' · ' + keyLabel(this.settings.keys[key]) }
      update()
      button.onclick = () => {
        button.textContent = 'Press a key'
        button.onkeydown = event => {
          event.preventDefault()
          if (event.code !== 'Escape') {
            if (event.ctrlKey || event.altKey || event.metaKey || !validKey(event.code)
              || Object.values(this.settings.keys).includes(event.code) && this.settings.keys[key] !== event.code) {
              status.textContent = 'That key is reserved or already assigned.'
              return
            }
            this.settings.keys[key] = event.code
            this.dialog.dispatchEvent(new Event('input'))
          }
          status.textContent = ''
          update()
          button.onkeydown = null
        }
      }
      button.onblur = () => { update(); button.onkeydown = null }
      bindings.append(button)
    }
    const fullscreen = root.querySelector<HTMLInputElement>('[name=screen]')
    const syncScreen = () => { if (fullscreen) fullscreen.checked = !!document.fullscreenElement }
    syncScreen()
    document.addEventListener('fullscreenchange', syncScreen, options)
    fullscreen?.addEventListener('change', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      } catch { status.textContent = 'Fullscreen is unavailable here.' }
      syncScreen()
    }, options)
    range.value = String(this.settings.sensitivity * 100)
    output.value = range.value + '%'
    invert.checked = this.settings.invertY
    voices.checked = this.settings.voices
    select.value = this.settings.quality
    this.dialog.addEventListener('input', () => {
      output.value = range.value + '%'
      this.settings.sensitivity = Number(range.value) / 100
      this.settings.invertY = invert.checked
      this.settings.voices = voices.checked
      this.settings.quality = select.value as Quality
      this.dirty = true
      try { localStorage.setItem(storageKey, JSON.stringify(this.settings)) }
      catch { status.textContent = 'Settings apply for this session only.' }
    }, options)
    window.addEventListener('resize', () => { this.dirty = true }, options)
  }

  bindSound(sound: DuelSound) {
    const test = this.dialog.querySelector<HTMLButtonElement>('.sound-test')
    if (!test) return
    const line = this.dialog.querySelector('.test-line span')!
    test.onclick = async () => {
      sound.voices = this.settings.voices
      if (!sound.voices) { line.textContent = 'Turn on Voices & meme clips'; return }
      test.disabled = true
      line.textContent = 'Checking clips…'
      line.textContent = await sound.testVoices()
      test.disabled = false
    }
    this.dialog.addEventListener('close', () => sound.stopCommentary())
  }

  result(title: string, reason: string, winner = '', stats: string[] = []) {
    const text = this.root.querySelector<HTMLElement>('.round-result')!
    const card = text.parentElement!
    card.hidden = !title
    card.querySelector('small')!.textContent = 'BULALO BREAKDOWN   /   ' + reason
    text.textContent = title === 'Draw' ? 'TABLA!' : title === 'You win' ? 'PANALO!' : 'TALO!'
    card.querySelector('b')!.textContent = winner ? winner + ' ang nanalo' : 'Sabay bumagsak!'
    card.querySelectorAll('dd').forEach((el,i) => { el.textContent = stats[i] ?? '' })
    this.root.classList.toggle('finished', !!title)
    this.label.textContent = title ? 'Rematch' : 'Play'
    this.notice.textContent = ''
  }

  bind(returnToTitle: () => void) {
    this.back.onclick = () => {
      returnToTitle()
      this.started = false
      this.dirty = true
      this.root.classList.remove('paused')
      this.result('', '')
      this.back.hidden = true
      this.button.focus()
    }
  }

  redraw() { this.dirty = true }

  needsRender() {
    const draw = this.dirty
    this.dirty = false
    return draw
  }

  ready() {
    this.button.disabled = false
    this.notice.textContent = ''
  }

  message(text: string) { this.notice.textContent = text }

  capture(active: boolean) {
    this.started ||= active
    this.root.hidden = active
    if (!this.root.classList.contains('finished')) this.notice.textContent = ''
    if (this.started && !active) {
      if (!this.root.classList.contains('finished')) this.label.textContent = 'Resume'
      this.root.classList.add('paused')
      this.back.hidden = false
    }
  }
}
