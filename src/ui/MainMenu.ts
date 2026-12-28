import './menu.css'

export type Quality = 'Auto' | 'Low' | 'High'
export type Settings = { sensitivity: number; invertY: boolean; quality: Quality }
const storageKey = 'pinoy-brawl.settings.1'

export function readSettings(): Settings {
  const result: Settings = { sensitivity: 1, invertY: false, quality: 'Auto' }
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    if (Number.isFinite(saved.sensitivity)) result.sensitivity = Math.max(0.3, Math.min(2, saved.sensitivity))
    result.invertY = saved.invertY === true
    if (saved.quality === 'Low' || saved.quality === 'High') result.quality = saved.quality
  } catch { /* Use session defaults if storage is unavailable. */ }
  return result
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
          <button class="action primary" disabled>${icon(play)}<span>Play</span></button>
          <button class="action configure">${icon(gear)}<span>Settings</span></button>
          <button class="back-title" hidden>Return to main menu</button>
          <p role="status">Loading Bulalo Breakdown…</p>
        </div>
      </div>
      <div class="arena-stamp">${icon('<path fill-rule="evenodd" d="M12 24Q3 14 3 9a9 9 0 1 1 18 0q0 5-9 15M15 9a3 3 0 1 0-6 0 3 3 0 1 0 6 0"/>')}Bulalo Breakdown</div>
      <dialog aria-labelledby="settings-title">
        <form method="dialog">
          <header><h2 id="settings-title">Settings</h2><button aria-label="Close settings">×</button></header>
          <label>Mouse sensitivity <output></output><input type="range" min="30" max="200" step="5"></label>
          <label>Invert camera Y<input type="checkbox" name="invert"></label>
          <label>Graphics<select><option>Auto</option><option>Low</option><option>High</option></select></label>
          ${document.fullscreenEnabled ? '<label>Fullscreen<input type="checkbox" name="screen"></label>' : ''}
          <details><summary>Controls</summary>
            <dl>
              <dt>WASD</dt><dd>Move or swing</dd>
              <dt>Shift / Space</dt><dd>Sprint / Jump</dd>
              <dt>Mouse</dt><dd>Look and aim</dd>
              <dt>Hold LMB / RMB</dt><dd>Left / right grip</dd>
              <dt>Shift + drag ↓ / ↑</dt><dd>Pull up / lower while anchored</dd>
              <dt>Tap F</dt><dd>Pick up or drop</dd>
              <dt>Hold F</dt><dd>Charge, release to throw</dd>
              <dt>Esc</dt><dd>Pause and release grips</dd>
            </dl>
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
    const select = root.querySelector('select')!
    const status = root.querySelector('small')!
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
    select.value = this.settings.quality
    this.dialog.addEventListener('input', () => {
      output.value = range.value + '%'
      this.settings.sensitivity = Number(range.value) / 100
      this.settings.invertY = invert.checked
      this.settings.quality = select.value as Quality
      this.dirty = true
      try { localStorage.setItem(storageKey, JSON.stringify(this.settings)) }
      catch { status.textContent = 'Settings apply for this session only.' }
    }, options)
    window.addEventListener('resize', () => { this.dirty = true }, options)
  }

  bind(returnToTitle: () => void) {
    this.back.onclick = () => {
      returnToTitle()
      this.started = false
      this.dirty = true
      this.root.classList.remove('paused')
      this.label.textContent = 'Play'
      this.back.hidden = true
      this.button.focus()
    }
  }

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
    this.notice.textContent = ''
    if (this.started && !active) {
      this.label.textContent = 'Resume'
      this.root.classList.add('paused')
      this.back.hidden = false
    }
  }
}
