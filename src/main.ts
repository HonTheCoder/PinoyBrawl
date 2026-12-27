import './playground.css'
import { startPlayground } from './core/startPlayground.ts'

const app = document.querySelector<HTMLElement>('#app')
if (!app) throw new Error('Missing playground container')

const lifetime = new AbortController()
void startPlayground(app, lifetime.signal)

if (import.meta.hot) {
  import.meta.hot.dispose(() => lifetime.abort())
}
