// Only team fabric, piping and accent colors vary. Skin, tape and soles stay neutral.
export const red = 0xe42336,
  dark = 0x181e43,
  gold = 0xffb71b,
  stripe = 0x3562d7
export const colors = {
  Manila: [red, dark, gold, stripe],
  Pacific: [0x1d61e6, 0x121d42, 0x45e2d4, 0x2251a5],
  Ube: [0x8244cc, 0x2b163e, 0xffbd48, 0xee5187],
  Jade: [0x008e78, 0x072e38, 0xe6ef50, 0xff743c],
}
export function sun({ oval }, x, y, z, r) {
  oval(gold, [x, y, z], [r * 0.52, r * 0.52, 0.007], 0, 16, 6)
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    oval(
      gold,
      [x + r * 0.81 * Math.sin(a), y + r * 0.81 * Math.cos(a), z - 0.001],
      [r * 0.108, r * 0.245, 0.005],
      -a,
      8,
      5,
    )
  }
}
