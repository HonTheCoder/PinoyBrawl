import { berry, ocean, cream, lagoon, mango, skin } from '../../buni_fouler/palette.mjs'
export function hands({ region, loft, oval, stroke }) {
  for (const s of [-1, 1]) {
    region('hand', s)
    const place = (g) => g.rotateZ(s * 0.48).translate(s * 0.54, 0.603, 0.037)
    // The underside follows the base hand support rings used by GetUpFaceDown.
    place(
      loft(
        skin,
        0,
        [
          [-0.313, 0, 0, 0.02],
          [-0.305, 0.064, 0.068, 0.02],
          [-0.281, 0.118, 0.115, 0.024],
          [-0.238, 0.152, 0.147, 0.027],
          [-0.176, 0.165, 0.152, 0.023],
          [-0.125, 0.152, 0.139, 0.016],
          [-0.084, 0.135, 0.121, 0.009],
          [-0.056, 0.113, 0.107],
          [-0.034, 0.098, 0.094],
          [0.006, 0.086, 0.082],
          [0.039, 0.075, 0.073],
          [0.051, 0, 0],
        ],
        0.88,
        24,
      ),
    )
    place(oval(skin, [-s * 0.104, -0.136, 0.102], [0.074, 0.095, 0.067], s * 0.62, 16, 10))
    place(
      stroke(
        0x903f32,
        [
          [-s * 0.143, -0.198, 0.11],
          [-s * 0.087, -0.193, 0.146],
          [-s * 0.04, -0.161, 0.147],
        ],
        [0, 0.004, 0.003, 0],
        7,
        8,
      ),
    )
    for (const x of [-0.064, 0, 0.064]) {
      const z = x === 0 ? 0.175 : 0.164
      place(
        stroke(
          0x993f2e,
          [
            [x, -0.2, z - 0.006],
            [x, -0.178, z],
            [x, -0.147, z - 0.013],
          ],
          [0, 0.004, 0.0035, 0],
          6,
          6,
        ),
      )
    }
  }
}
export function cuffs({ region, loft, oval }, beads = false) {
  for (const s of [-1, 1]) {
    region('hand', s)
    const place = (g) => g.rotateZ(s * 0.48).translate(s * 0.54, 0.603, 0.037)
    const ring = (c, y, h, r) =>
      place(
        loft(
          c,
          0,
          [
            [y - h, 0, 0],
            [y - h, r - 0.005, r - 0.005],
            [y - h + 0.005, r, r],
            [y + h - 0.005, r, r],
            [y + h, r - 0.005, r - 0.005],
            [y + h, 0, 0],
          ],
          1,
          18,
        ),
      )
    if (beads) {
      ring(ocean, -0.01, 0.031, 0.105)
      for (let j = 0; j < 12; j++) {
        const a = (j * Math.PI) / 6
        place(
          oval(
            [berry, mango, lagoon, cream][j % 4],
            [Math.sin(a) * 0.106, -0.012, Math.cos(a) * 0.106],
            [0.029, 0.031, 0.029],
            0,
            8,
            6,
          ),
        )
      }
    } else {
      ring(ocean, -0.012, 0.05, 0.114)
      ring(cream, -0.006, 0.031, 0.116)
      ring(berry, -0.006, 0.013, 0.118)
    }
  }
}
