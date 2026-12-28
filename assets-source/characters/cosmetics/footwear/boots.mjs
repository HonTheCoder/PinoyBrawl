import { red, dark, gold } from '../../nani_pakyaw/palette.mjs'
// Over the shared shoe profile, keeping the approved contact vertices intact.
export function bootTrim({ region, loft, stroke, oval }) {
  for (const s of [-1, 1]) {
    region('sock', s)
    const x = s * 0.155
    loft(
      dark,
      x,
      [
        [0.146, 0, 0],
        [0.159, 0.105, 0.099, -0.008],
        [0.219, 0.102, 0.099, -0.009],
        [0.259, 0.099, 0.096, -0.009],
        [0.266, 0, 0],
      ],
      1,
      18,
    )
    loft(
      red,
      x,
      [
        [0.229, 0, 0],
        [0.231, 0.103, 0.1, -0.009],
        [0.251, 0.103, 0.099, -0.009],
        [0.253, 0, 0],
      ],
      1,
      18,
    )
    for (const y of [0.194, 0.219])
      stroke(
        gold,
        [
          [x - 0.053, y - 0.007, 0.072],
          [x, y, 0.091],
          [x + 0.053, y - 0.007, 0.072],
        ],
        [0, 0.007, 0.007, 0.007, 0],
        6,
        8,
      )
  }
}
