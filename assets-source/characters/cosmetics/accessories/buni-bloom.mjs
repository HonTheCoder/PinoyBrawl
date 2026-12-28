import { berry, cream, mango, ink } from '../../buni_fouler/palette.mjs'
export function bloom({ region, oval }) {
  region('sleeve', -1)
  // Sewn sampaguita pin on the right sleeve.
  const place = (g) => g.rotateY(-0.81).rotateX(-0.18).translate(-0.417, 0.978, 0.089)
  place(oval(ink, [0, 0, 0], [0.059, 0.059, 0.013], 0, 16))
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    place(oval(cream, [Math.sin(a) * 0.03, Math.cos(a) * 0.03, 0.012], [0.016, 0.029, 0.012], -a, 10, 6))
  }
  place(oval(mango, [0, 0, 0.022], [0.02, 0.02, 0.014]))
}
