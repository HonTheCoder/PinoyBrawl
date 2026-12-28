import { ink, cream, berry, mango } from '../../buni_fouler/palette.mjs'
export function sunnies({ region, oval, stroke }) {
  region('head')
  for (const s of [-1, 1]) {
    const disk = (c, w, h, z) =>
      oval(c, [0, 0, 0], [w, h, 0.017], 0, 24, 10)
        .rotateY(0.29 * s)
        .translate(s * 0.144, 1.361, z)
    disk(berry, 0.132, 0.121, 0.301)
    disk(ink, 0.119, 0.109, 0.312)
    disk(0x254061, 0.113, 0.101, 0.318)
    for (const k of [-1, 1]) {
      const x = s * 0.144 + k * 0.024,
        z = 0.334 - 0.007 * s * k
      stroke(
        0x71cbd6,
        [
          [x - 0.026, 1.32, z + s * 0.006],
          [x, 1.362, z],
          [x + 0.033, 1.414, z - s * 0.011],
        ],
        [0, 0.009, 0.01, 0],
        6,
        6,
      )
    }
    stroke(
      berry,
      [
        [s * 0.246, 1.379, 0.266],
        [s * 0.312, 1.393, 0.224],
        [s * 0.352, 1.39, 0.096],
        [s * 0.351, 1.372, -0.043],
      ],
      [0, 0.016, 0.014, 0.014, 0],
      8,
      12,
    )
    oval(mango, [s * 0.278, 1.389, 0.255], [0.017, 0.013, 0.013])
  }
  stroke(
    berry,
    [
      [-0.049, 1.37, 0.333],
      [0, 1.382, 0.341],
      [0.049, 1.37, 0.333],
    ],
    [0, 0.015, 0.014, 0],
    10,
    8,
  )
}
