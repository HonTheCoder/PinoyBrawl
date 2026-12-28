import * as nani from '../../assets-source/characters/nani_pakyaw/wardrobe.mjs'
import * as buni from '../../assets-source/characters/buni_fouler/wardrobe.mjs'
import * as nice from '../../assets-source/characters/nice_gondo/wardrobe.mjs'
import * as bulalord from '../../assets-source/characters/bulalord/wardrobe.mjs'
import { colors as manila } from '../../assets-source/characters/nani_pakyaw/palette.mjs'
import { colors as mango } from '../../assets-source/characters/buni_fouler/palette.mjs'

// Expected counts are independent of the loaded files so missing variants fail validation.
export const rosterSpecs = {
  'nani-pakyaw': { wardrobe: nani, colors: manila, clips: 36, sets: 128 },
  'buni-fouler': { wardrobe: buni, colors: mango, clips: 39, sets: 128 },
  'nice-gondo': { wardrobe: nice, colors: nice.palettes, clips: 36, sets: 128 },
  bulalord: { wardrobe: bulalord, colors: bulalord.palettes, clips: 33, sets: 4 },
}
