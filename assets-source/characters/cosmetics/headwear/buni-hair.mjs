import { Color } from 'three'
import { cherry, plum } from '../../buni_fouler/palette.mjs'

// Fixed hair dyes and tie. Outfit swatches are independent of Buni's identifying colors.
const tie = 0xffb62b,
  ruby = 0x921c42,
  gloss = 0xe94b61
function roots(g, low, high, from = plum, to = cherry) {
  const { position: p, color: c } = g.attributes
  const start = new Color(from),
    end = new Color(to),
    v = new Color()
  for (let i = 0; i < p.count; i++) {
    const t = Math.max(0, Math.min(1, (p.getY(i) - low) / (high - low)))
    v.lerpColors(start, end, t * t * (3 - 2 * t)).toArray(c.array, i * 3)
  }
  return g
}
// Sweep the lower rings up over the forehead. Both styles skin only to draft_head.
function crown({ loft }, bob) {
  const cap = loft(
    cherry,
    0,
    bob
      ? [
          [1.237, 0, 0, -0.118],
          [1.245, 0.24, 0.204, -0.097],
          [1.268, 0.334, 0.263, -0.066],
          [1.349, 0.363, 0.287, -0.048],
          [1.477, 0.372, 0.308, -0.026],
          [1.566, 0.362, 0.312, -0.015],
          [1.65, 0.335, 0.299, -0.011],
          [1.74, 0.291, 0.258, -0.004],
          [1.795, 0.207, 0.193, 0.004],
          [1.828, 0.12, 0.124, 0.005],
          [1.842, 0, 0, 0.014],
        ]
      : [
          [1.244, 0, 0, -0.11],
          [1.27, 0.191, 0.197, -0.069],
          [1.319, 0.28, 0.233, -0.05],
          [1.398, 0.327, 0.277, -0.035],
          [1.485, 0.341, 0.297, -0.021],
          [1.544, 0.334, 0.295, -0.013],
          [1.594, 0.29, 0.253, -0.015],
          [1.633, 0.222, 0.193, -0.022],
          [1.661, 0.129, 0.119, -0.036],
          [1.672, 0, 0, -0.042],
        ],
    0.94,
    40,
  )
  const p = cap.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i)
    const f = Math.max(0, Math.min(1, (z + 0.096) / 0.281))
    const edge = bob ? 1.68 : 1.632
    const target = (bob ? 1.557 : 1.529) + 0.025 * Math.sin(Math.abs(x) * 12) - 0.02 * x
    const t = Math.max(0, Math.min(1, (edge - y) / (edge - 1.245)))
    p.setY(i, y + (target - 1.245) * f * t)
  }
  cap.computeVertexNormals()
  return roots(cap, 1.364, 1.65)
}
export function sweptBun(kit) {
  const { region, loft, oval, stroke } = kit
  region('head')
  crown(kit, false)
  // Winding ridges lead into the tie, visible from the chase camera.
  for (const s of [-1, 1]) {
    roots(
      stroke(
        cherry,
        [
          [-0.043 * s, 1.529, 0.248],
          [0.102 * s, 1.569, 0.233],
          [0.244 * s, 1.57, 0.166],
          [0.307 * s, 1.541, 0.059],
          [0.316 * s, 1.455, -0.039],
        ],
        [0, 0.046, 0.054, 0.047, 0.025, 0],
        14,
        18,
      ),
      1.46,
      1.615,
    )
    stroke(
      gloss,
      [
        [0.053 * s, 1.593, 0.26],
        [0.126 * s, 1.607, 0.255],
        [0.204 * s, 1.599, 0.223],
        [0.267 * s, 1.574, 0.172],
      ],
      [0, 0.009, 0.006, 0],
      6,
      10,
    )
    for (const d of [0, 1]) {
      const a = 0.48 + 0.64 * d
      const pts = [
        [1.331, 0.291],
        [1.433, 0.318],
        [1.521, 0.314],
        [1.601, 0.255],
        [1.659, 0.108],
      ].map(([y, r], i) => [s * Math.sin(a) * r, y, -Math.cos(a) * r - 0.008])
      roots(stroke(ruby, pts, [0, 0.012, 0.021, 0.022, 0], 9, 13), 1.37, 1.59, plum, 0x971836)
    }
    // S-curved cheek locks taper just above the shoulder sweep.
    roots(
      stroke(
        cherry,
        [
          [0.209 * s, 1.566, 0.16],
          [0.287 * s, 1.506, 0.154],
          [0.29 * s, 1.424, 0.167],
          [0.264 * s, 1.337, 0.194],
          [0.282 * s, 1.28, 0.181],
          [0.303 * s, 1.266, 0.153],
        ],
        [0, 0.038, 0.044, 0.033, 0.02, 0.011, 0],
        12,
        22,
      ),
      1.301,
      1.515,
      ruby,
      cherry,
    )
    stroke(
      gloss,
      [
        [0.293 * s, 1.522, 0.19],
        [0.301 * s, 1.458, 0.201],
        [0.279 * s, 1.388, 0.215],
        [0.274 * s, 1.337, 0.224],
      ],
      [0, 0.007, 0.005, 0],
      6,
      10,
    )
  }
  // Mango tie and coiled bun. Exact top pole is 1.842 sculpt units.
  loft(
    tie,
    0,
    [
      [1.614, 0, 0, -0.029],
      [1.625, 0.148, 0.15, -0.032],
      [1.647, 0.166, 0.163, -0.037],
      [1.683, 0.165, 0.161, -0.042],
      [1.694, 0.14, 0.139, -0.042],
      [1.7, 0, 0, -0.04],
    ],
    0.95,
    28,
  )
  oval(0xffd762, [0.129, 1.652, -0.145], [0.052, 0.042, 0.048])
  for (const s of [-1, 1]) oval(tie, [0.122 + s * 0.068, 1.67, -0.167], [0.065, 0.037, 0.026], s * 0.55)
  roots(
    loft(
      cherry,
      0,
      [
        [1.666, 0, 0, -0.047],
        [1.679, 0.128, 0.123, -0.046],
        [1.705, 0.172, 0.156, -0.046],
        [1.762, 0.183, 0.167, -0.052],
        [1.808, 0.14, 0.138, -0.054],
        [1.835, 0.084, 0.085, -0.054],
        [1.842, 0, 0, -0.054],
      ],
      0.98,
      30,
    ),
    1.665,
    1.79,
    ruby,
    cherry,
  )
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI * 2) / 7
    const path = [
      [1.682, 0.13],
      [1.726, 0.172],
      [1.779, 0.169],
      [1.818, 0.117],
      [1.833, 0.038],
    ].map(([y, r], j) => [Math.sin(a + j * 0.205) * r, y, -0.05 + Math.cos(a + j * 0.205) * r * 0.92])
    stroke(i % 2 ? 0xc9294f : 0xa51e40, path, [0, 0.022, 0.026, 0.016, 0], 10, 12)
  }
}
export function sideBob(kit) {
  const { region, stroke, oval } = kit
  region('head')
  crown(kit, true)
  // Side part with a long sweeping fringe and rounded undercut ends.
  for (const s of [-1, 1]) {
    roots(
      stroke(
        cherry,
        [
          [s * 0.264, 1.659, 0.088],
          [s * 0.311, 1.528, 0.115],
          [s * 0.322, 1.383, 0.136],
          [s * 0.315, 1.295, 0.138],
          [s * 0.268, 1.245, 0.124],
        ],
        [0, 0.071, 0.075, 0.067, 0.045, 0],
        14,
        20,
      ),
      1.25,
      1.56,
      ruby,
      cherry,
    )
    stroke(
      0xf05567,
      [
        [s * 0.354, 1.557, 0.147],
        [s * 0.369, 1.483, 0.168],
        [s * 0.361, 1.403, 0.196],
        [s * 0.35, 1.374, 0.198],
      ],
      [0, 0.009, 0.008, 0],
      7,
      10,
    )
    for (const a of [0.32, 0.75, 1.14]) {
      const path = [
        [1.276, 0.29],
        [1.35, 0.328],
        [1.47, 0.33],
        [1.612, 0.295],
        [1.744, 0.245],
      ].map(([y, r]) => [s * Math.sin(a) * r * 1.08, y, -Math.cos(a) * r - 0.002])
      roots(stroke(cherry, path, [0, 0.021, 0.016, 0.014, 0], 8, 16), 1.31, 1.6, plum, ruby)
    }
  }
  roots(
    stroke(
      cherry,
      [
        [0.194, 1.632, 0.153],
        [0.118, 1.663, 0.235],
        [-0.022, 1.619, 0.273],
        [-0.147, 1.572, 0.246],
        [-0.264, 1.531, 0.205],
        [-0.32, 1.427, 0.133],
      ],
      [0, 0.06, 0.078, 0.07, 0.053, 0.032, 0],
      16,
      26,
    ),
    1.456,
    1.679,
    ruby,
    cherry,
  )
  stroke(
    gloss,
    [
      [-0.245, 1.562, 0.246],
      [-0.141, 1.611, 0.302],
      [-0.026, 1.654, 0.339],
      [0.052, 1.681, 0.315],
    ],
    [0, 0.012, 0.009, 0],
    8,
    14,
  )
  for (const k of [0, 1])
    oval(tie, [0.267, 1.56 + k * 0.035, 0.213], [0.07, 0.01, 0.013], -0.36, 14, 6).translate(0, 0, 0.01)
}
