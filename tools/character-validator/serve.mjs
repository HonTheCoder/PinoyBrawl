import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const at = (relative) => fileURLToPath(new URL(relative, import.meta.url))
const server = await createServer({
  root: at('.'),
  configFile: false,
  publicDir: false,
  cacheDir: at('../../node_modules/.vite-character'),
  server: {
    host: '127.0.0.1',
    port: 5187,
    strictPort: true,
    fs: {
      allow: [
        at('.'),
        at('../../assets-source/characters/base_humanoid/models/'),
        at('../../assets-source/characters/base_humanoid/rig/'),
        at('../../assets-source/characters/base_humanoid/animations/'),
        at('../../assets-source/characters/base_humanoid/review/base-motion.glb'),
        at('../../assets-source/characters/base_humanoid/review/validation.json'),
        at('../../assets-source/characters/base_humanoid/review/base-motion-run.glb'),
        at('../../assets-source/characters/base_humanoid/review/validation-run.json'),
        at('../../apps/client/public/assets/characters/base-humanoid.glb'),
        at('../../assets-source/characters/base_humanoid/handoff/asset-checks.json'),
        at('../../apps/client/public/assets/animations/'),
        at('../../apps/client/public/assets/characters/nani-pakyaw/'),
        at('../../assets-source/characters/nani_pakyaw/'),
        at('../../assets-source/characters/base_humanoid/rig/approved-rig.json'),
        at('../../apps/client/public/assets/characters/buni-fouler/'),
        at('../../assets-source/characters/buni_fouler/'),
        at('../../apps/client/public/assets/characters/bulalord/'),
        at('../../assets-source/characters/bulalord/'),
        at('../../node_modules/'),
      ],
    },
  },
})
await server.listen()
server.printUrls()
