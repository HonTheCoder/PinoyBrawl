import { Float32BufferAttribute, MathUtils, Uint16BufferAttribute } from 'three'

const { smoothstep: smooth, clamp } = MathUtils

// Use the distance along the limb for the paint gradient. On the inside
// of a bend, distribute compression across more loops. The outside can
// take a shorter transition to retain a round elbow or knee.
function hinge(distance, inside, extent) {
  const u = clamp(distance / extent, -1, 1)
  const ease = 1.1 * smooth(inside, -0.01, 0.097)
  return 0.5 + (0.5 * u) / (1 + ease * (1 - u * u))
}

export function paintSkin(geometry, regions, index, scale, { gloves = true } = {}) {
  const p = geometry.attributes.position
  const indices = new Uint16BufferAttribute(new Uint16Array(p.count * 4), 4)
  const weights = new Float32BufferAttribute(new Float32Array(p.count * 4), 4)
  function paint(i, first, second = first, t = 0, third = first, w = 0) {
    if (index[first] === undefined || index[second] === undefined || index[third] === undefined)
      throw new Error('Unknown joint for vertex ' + i)
    indices.setXYZW(i, index[first], index[second], index[third], 0)
    weights.setXYZW(i, 1 - t - w, t, w, 0)
  }

  for (const { role, side, start, end } of regions) {
    const key = side === 1 ? 'left' : 'right'
    for (let i = start; i < end; i++) {
      const x = Math.abs(p.getX(i)) / scale,
        y = p.getY(i) / scale,
        z = p.getZ(i) / scale
      switch (role) {
        case 'head':
          paint(i, 'head')
          break
        case 'neck':
          paint(i, 'chest', 'neck', smooth(y, 1.04, 1.11))
          break
        case 'torso': {
          const shoulder = 0.26 * smooth(x, 0.13, 0.246) * smooth(y, 0.912, 1.032)
          if (y < 0.79) paint(i, 'pelvis', 'spine', smooth(y, 0.625, 0.79))
          else
            paint(
              i,
              'chest',
              'spine',
              (1 - smooth(y, 0.79, 0.965)) * (1 - shoulder),
              p.getX(i) > 0 ? 'leftShoulder' : 'rightShoulder',
              shoulder,
            )
          break
        }
        case 'pelvis':
          paint(i, 'pelvis')
          break
        case 'sleeve': {
          const seam = 0.32 * (1 - smooth(x, 0.15, 0.29)) * smooth(y, 0.93, 1.04)
          paint(i, key + 'UpperArm', key + 'Shoulder', seam)
          break
        }
        case 'arm': {
          const d = 0.49 * (x - 0.424) - 0.872 * (y - 0.812)
          const elbow = hinge(d, z + 0.012, 0.144)
          const wrist = smooth(d, gloves ? 0.122 : 0.139, 0.271)
          paint(i, key + 'Forearm', key + 'UpperArm', 1 - elbow, key + 'Hand', wrist * elbow)
          break
        }
        // Lock all glove padding, thumb and trim to the hand. The forearm
        // absorbs wrist flex under the cuff without changing the grip offset.
        case 'hand':
          paint(i, key + 'Hand')
          break
        case 'shorts':
          paint(i, key + 'Thigh', 'pelvis', 0.52 * smooth(y, 0.4, 0.668))
          break
        case 'leg':
          paint(i, key + 'Thigh', key + 'Shin', hinge(0.36 - y, 0.016 - z, 0.145))
          break
        case 'sock':
          paint(i, key + 'Shin', key + 'Foot', 1 - smooth(y, 0.14, 0.215))
          break
        case 'shoe':
          paint(i, key + 'Foot')
          break
        default:
          throw new Error('No weighting rule for ' + role)
      }
    }
  }
  geometry.setAttribute('skinIndex', indices)
  geometry.setAttribute('skinWeight', weights)
}
