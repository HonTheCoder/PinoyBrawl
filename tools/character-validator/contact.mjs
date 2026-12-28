import { Ray, Vector3 } from 'three'

const ray = new Ray()
const hit = new Vector3()
function crosses(a, b) {
  for (const [p, q] of [
    [a.a, a.b],
    [a.b, a.c],
    [a.c, a.a],
  ]) {
    ray.origin.copy(p)
    ray.direction.subVectors(q, p).normalize()
    if (
      ray.intersectTriangle(b.a, b.b, b.c, false, hit) &&
      hit.distanceToSquared(p) <= p.distanceToSquared(q) + 1e-12
    )
      return true
  }
  return false
}
export function touches(a, b) {
  if (!a.bounds.intersectsBox(b.bounds)) return false
  for (const f of a.faces) {
    if (!f.box.intersectsBox(b.bounds)) continue
    for (const g of b.faces) {
      if (f.box.intersectsBox(g.box) && (crosses(f.triangle, g.triangle) || crosses(g.triangle, f.triangle)))
        return true
    }
  }
  return false
}
