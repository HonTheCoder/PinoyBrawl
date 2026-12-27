import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const vector = (p) => new Vector3(...p)
const signedPower = (v, n) => Math.sign(v) * Math.abs(v) ** n

// Continuous rings with a shared seam, and a single vertex at each pole.
// Each row supplies a section center and its horizontal and depth radii.
function surface(rows, segments, power, basis) {
  const points = [],
    indices = []
  let prev
  rows.forEach(([x, y, z, w, d], i) => {
    const ring = []
    const pole = i === 0 || i === rows.length - 1
    for (let j = 0; j < (pole ? 1 : segments); ++j) {
      const a = (j * 2 * Math.PI) / segments
      const p = new Vector3(w * signedPower(Math.sin(a), power), 0, d * signedPower(Math.cos(a), power))
      if (basis) p.applyQuaternion(basis[i])
      ring.push(points.length / 3)
      points.push(x + p.x, y + p.y, z + p.z)
    }
    if (prev) {
      for (let j = 0; j < segments; j++) {
        const a = prev[j % prev.length],
          b = prev[(j + 1) % prev.length]
        const c = ring[j % ring.length],
          e = ring[(j + 1) % ring.length]
        if (a !== b) indices.push(a, b, c)
        if (c !== e) indices.push(b, e, c)
      }
    }
    prev = ring
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(points, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export function sculpt() {
  const parts = []
  // Keep an authoring map outside the merged geometry for draft skinning.
  const regions = []
  let count = 0
  function region(role, side = 0) {
    regions.push({ role, side, start: count, end: count })
  }
  function paint(g, shade) {
    const color = new Color(shade)
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i)
    g.setAttribute('color', new Float32BufferAttribute(colors, 3))
    count += g.attributes.position.count
    regions.at(-1).end = count
    parts.push(g)
    return g
  }

  // Rows: height, half-width, half-depth, optional forward and lateral offsets.
  function loft(color, x, profile, power = 1, segments = 20) {
    const rows = profile.map(([y, w, d, z = 0, dx = 0]) => [x + dx, y, z, w, d])
    return paint(surface(rows, segments, power), color)
  }

  function oval(color, center, radii, tilt = 0, segments = 12, bands = 8) {
    const rows = []
    for (let i = 0; i <= bands; i++) {
      const a = Math.PI * (i / bands - 0.5)
      rows.push([0, radii[1] * Math.sin(a), 0, radii[0] * Math.cos(a), radii[2] * Math.cos(a)])
    }
    return paint(
      surface(rows, segments, 1)
        .rotateZ(tilt)
        .translate(...center),
      color,
    )
  }

  // Tapered strokes. Parallel transport prevents a sudden twist on curved paths.
  function stroke(color, path, radius, segments = 8, steps = 8) {
    const curve = new CatmullRomCurve3(path.map(vector))
    const basis = [],
      rows = []
    let dir = new Vector3(0, 1, 0)
    let rotation = new Quaternion()
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const tangent = curve.getTangent(t)
      rotation = new Quaternion().setFromUnitVectors(dir, tangent).multiply(rotation)
      dir = tangent
      basis.push(rotation)
      const u = t * (radius.length - 1)
      const a = Math.min(Math.floor(u), radius.length - 2)
      const r = radius[a] + (radius[a + 1] - radius[a]) * (u - a)
      rows.push([...curve.getPoint(t).toArray(), r, r])
    }
    return paint(surface(rows, segments, 1, basis), color)
  }

  function finish(name) {
    const g = mergeGeometries(parts)
    for (const p of parts) p.dispose()
    parts.length = 0
    const mesh = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.79 }))
    mesh.name = name
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
  return { loft, oval, stroke, region, regions, finish }
}
