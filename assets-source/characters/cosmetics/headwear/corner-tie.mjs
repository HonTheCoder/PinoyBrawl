import { red, gold, dark, sun } from '../../nani_pakyaw/palette.mjs'
export function headband(kit) {
  const { loft, oval, stroke, region } = kit
  region('head')
  // The lower edge sits clear of the raised eyebrow. Tails follow the head.
  const band = (color, y, h, w, d) =>
    loft(
      color,
      0,
      [
        [y, 0, 0],
        [y, w - 0.007, d - 0.006, -0.011],
        [y + 0.004, w, d, -0.011],
        [y + h - 0.004, w, d, -0.011],
        [y + h, w - 0.006, d - 0.006, -0.011],
        [y + h, 0, 0],
      ],
      0.87,
      40,
    )
  band(red, 1.513, 0.094, 0.349, 0.307)
  band(gold, 1.521, 0.011, 0.35, 0.308)
  band(dark, 1.59, 0.01, 0.35, 0.308)
  sun(kit, 0, 1.56, 0.296, 0.036)
  oval(red, [-0.33, 1.555, -0.106], [0.064, 0.058, 0.061], -0.25)
  for (const [x, y, z, a] of [
    [-0.403, 1.48, -0.124, -0.72],
    [-0.366, 1.439, -0.16, -0.26],
  ]) {
    const place = (g) => g.rotateZ(a).translate(x, y, z)
    place(
      loft(
        red,
        0,
        [
          [-0.125, 0, 0],
          [-0.105, 0.046, 0.014],
          [-0.051, 0.041, 0.017],
          [0.012, 0.029, 0.02],
          [0.102, 0.026, 0.019],
          [0.13, 0, 0],
        ],
        0.58,
        10,
      ),
    )
    place(
      loft(
        gold,
        0,
        [
          [-0.095, 0, 0],
          [-0.094, 0.046, 0.016],
          [-0.081, 0.045, 0.017],
          [-0.08, 0, 0],
        ],
        0.58,
        10,
      ),
    )
  }
}
