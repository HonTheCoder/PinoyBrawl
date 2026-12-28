import { red, dark, gold } from '../../nani_pakyaw/palette.mjs'
import { cream } from '../../nani_pakyaw/portrait.mjs'
export function wraps({ region, loft, oval, stroke }) {
  const edge = 0xe5c69e
  for (const s of [-1, 1]) {
    region('hand', s)
    const place = (g) => g.rotateZ(s * 0.48).translate(s * 0.54, 0.603, 0.037)
    const tape = (c, y, h, r, z = 0, tilt = 0) =>
      place(
        loft(
          c,
          0,
          [
            [-h, 0, 0],
            [-h, r - 0.006, r * 0.91 - 0.006],
            [-h + 0.005, r, r * 0.91],
            [h - 0.005, r, r * 0.91],
            [h, r - 0.006, r * 0.91 - 0.006],
            [h, 0, 0],
          ],
          0.86,
          14,
        )
          .rotateZ(s * tilt)
          .translate(0, y, z),
      )
    tape(dark, 0.016, 0.069, 0.11)
    tape(red, 0.018, 0.058, 0.113)
    tape(gold, 0.061, 0.008, 0.115)
    tape(cream, -0.045, 0.029, 0.119)
    // Match the shared knuckle envelope exactly at all floor-bearing rings.
    // The stacked bindings are inset between those rings.
    const rows = [
      [-0.313, 0, 0, 0.02],
      [-0.305, 0.064, 0.068, 0.02],
      [-0.281, 0.118, 0.115, 0.024],
      [-0.238, 0.152, 0.147, 0.027],
      [-0.176, 0.167, 0.154, 0.023],
      [-0.125, 0.159, 0.145, 0.016],
      [-0.084, 0.14, 0.124, 0.009],
      [-0.056, 0.114, 0.109, 0],
      [-0.035, 0.105, 0.098, 0],
      [-0.025, 0, 0, 0],
    ]
    const profile = [],
      seams = []
    for (const [i, row] of rows.entries()) {
      profile.push(row)
      if (i < 2 || i > 6) continue
      for (const t of [0.37, 0.48, 0.58]) {
        const next = row.map((v, j) => v + (rows[i + 1][j] - v) * t)
        if (t === 0.48) {
          next[1] -= 0.002
          next[2] -= 0.002
          seams.push(profile.length)
        }
        profile.push(next)
      }
    }
    const pad = place(loft(cream, 0, profile, 0.88, 24))
    const shade = pad.attributes.color
    for (const ring of seams)
      for (let j = 0; j < 24; j++) shade.setXYZ(1 + (ring - 1) * 24 + j, 0.64, 0.46, 0.29)
    // Folded thumb and diagonal binding.
    place(oval(cream, [-s * 0.092, -0.162, 0.099], [0.064, 0.085, 0.062], s * 0.64, 16, 10))
    place(
      stroke(
        cream,
        [
          [s * 0.117, -0.19, 0.098],
          [s * 0.07, -0.142, 0.148],
          [0, -0.097, 0.14],
          [-s * 0.071, -0.064, 0.096],
        ],
        [0, 0.016, 0.018, 0.016, 0],
        10,
        14,
      ),
    )
    place(oval(dark, [0, 0.015, 0.104], [0.034, 0.034, 0.007], 0, 12, 6))
    place(oval(gold, [0, 0.015, 0.111], [0.019, 0.019, 0.005], 0, 10, 5))
  }
}
