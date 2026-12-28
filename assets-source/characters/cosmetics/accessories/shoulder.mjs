import { red, gold, dark } from '../../nani_pakyaw/palette.mjs'
// Three stitched bands on the left upper arm, weighted like the sleeve.
export function armband({ region, loft }) {
  region('sleeve', 1)
  for (const [c, y, h, r] of [
    [dark, 0, 0.038, 0.127],
    [red, 0, 0.028, 0.128],
    [gold, 0.014, 0.007, 0.13],
  ]) {
    loft(
      c,
      0,
      [
        [y - h, 0, 0],
        [y - h, r - 0.003, r - 0.005],
        [y - h + 0.003, r, r - 0.002],
        [y + h - 0.003, r, r - 0.002],
        [y + h, r - 0.003, r - 0.005],
        [y + h, 0, 0],
      ],
      1,
      20,
    )
      .rotateZ(0.54)
      .translate(0.339, 0.933, 0)
  }
}
