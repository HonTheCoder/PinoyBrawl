import { SHOW_SECONDS } from './src/combat/ShowTiming.ts'
import { statSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

// Keep the headless simulation out of the browser bundle and load the
// native Node TypeScript modules with their original GLB-relative URLs.
async function rooms({ httpServer }) {
  if (!httpServer) return
  const url = pathToFileURL(resolve('apps/server/src/rooms.mjs'))
  // Vite can restart inside the same Node process. A cached room module
  // otherwise keeps the old skip rules after a timing change.
  const version = statSync(url).mtimeMs
  const { installRooms } = await import(url.href + '?v=' + version)
  installRooms(httpServer, SHOW_SECONDS)
}

export default {
  plugins: [
    { name: 'pinoy-private-rooms', configureServer: rooms, configurePreviewServer: rooms },
  ],
}
