import { Group, Mesh, MeshBasicMaterial, CylinderGeometry, SphereGeometry, Vector3 } from 'three'

// Viewer-only. Draw in world space so the helper is never part of the character.
export function overlayFor({ joints, sockets }) {
  const overlay = new Group()
  const up = new Vector3(0, 1, 0)
  const stick = new CylinderGeometry(0.005, 0.005, 1, 8)
  const point = new SphereGeometry(0.015, 16, 10)
  const paint = (color) => new MeshBasicMaterial({ color, depthTest: false, depthWrite: false })
  const line = paint(0x152443),
    dot = paint(0x34edf3),
    grip = paint(0xffbd22)
  function add(g, m, order) {
    const mesh = new Mesh(g, m)
    mesh.renderOrder = order
    mesh.frustumCulled = false
    overlay.add(mesh)
    return mesh
  }
  const entries = []
  for (const joint of [...Object.values(joints), ...Object.values(sockets)]) {
    const socket = !joint.isBone
    const marker = add(point, socket ? grip : dot, 12)
    const outline = add(point, line, 11)
    outline.scale.setScalar(socket ? 1.9 : 1.37)
    if (socket) marker.scale.setScalar(1.51)
    const link = joint.parent.isBone && joint.parent !== joints.root ? add(stick, line, 10) : null
    entries.push({ joint, link, marker, outline })
  }
  function refresh() {
    const v = new Vector3()
    for (const { joint, link, marker, outline } of entries) {
      joint.getWorldPosition(marker.position)
      outline.position.copy(marker.position)
      if (link) {
        joint.parent.getWorldPosition(v)
        link.position.lerpVectors(v, marker.position, 0.5)
        v.sub(marker.position)
        link.scale.y = v.length()
        link.quaternion.setFromUnitVectors(up, v.normalize())
      }
    }
  }
  refresh()
  overlay.visible = false
  return { overlay, refresh }
}
