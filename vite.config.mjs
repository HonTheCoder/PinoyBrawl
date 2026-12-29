import { SHOW_SECONDS } from './src/combat/ShowTiming.ts'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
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
// Keep the optional soundboard outside dist. Both local Vite modes
// resolve individual files per request, even if one take is missing.
const library = resolve(process.env.LOCALAPPDATA || '.local', 'PinoyBrawl/soundboard')
const tracks = ['bulalo', 'reactions', 'panalo']
function loopback(req) {
  const address = req.socket.remoteAddress?.replace(/^::ffff:/, '')
  return ['127.0.0.1', '::1'].includes(address) && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '')
}
function localClips({ middlewares }) {
  middlewares.use('/local-sounds/', (req, res) => {
    const file = tracks.find(key => req.url === '/' + key + '.mp3')
    const path = file && resolve(library, file + '.mp3')
    if (!loopback(req) || !path || !existsSync(path)) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Content-Type', 'audio/mpeg')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    createReadStream(path).on('error', () => res.destroy()).pipe(res)
  })
}
function localPreview(server) {
  localClips(server)
  server.middlewares.use((req, res, next) => {
    if (!loopback(req) || !['/', '/index.html'].includes(req.url?.split('?')[0])) return next()
    const html = readFileSync(resolve(server.config.build.outDir, 'index.html'), 'utf8')
    res.setHeader('Content-Type', 'text/html;charset=utf-8')
    res.setHeader('Cache-Control', 'private, no-store')
    res.end(html.replace('</head>', '<meta name="pb-board" content="/local-sounds/"></head>'))
  })
}
export default {
  plugins: [
    { name: 'local-soundboard', configureServer: localClips, configurePreviewServer: localPreview },
    { name: 'pinoy-private-rooms', configureServer: rooms, configurePreviewServer: rooms },
  ],
}
