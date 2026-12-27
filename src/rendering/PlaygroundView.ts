import {
  BoxGeometry, Color, DirectionalLight, Fog, GridHelper, HemisphereLight, Mesh,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, Vector3,
  WebGLRenderer,
} from 'three'
import type { BufferGeometry, Material } from 'three'
import type { GrabbableProp } from '../physics/playgroundPhysics.ts'
import type { HandTarget } from '../interactions/PropTargeting.ts'
import type { HandGrabState } from '../interactions/StickyHands.ts'
import { FIXED_BOXES, FLOOR_SIZE, PROP_BOXES } from '../physics/playgroundPhysics.ts'

class PropView {
  readonly mesh: Mesh<BoxGeometry, MeshStandardMaterial>
  private readonly current = new Vector3()
  private readonly previous = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly previousRotation = new Quaternion()

  constructor(prop: GrabbableProp, box: (typeof PROP_BOXES)[number]) {
    this.prop = prop
    this.mesh = new Mesh(new BoxGeometry(...box.size), new MeshStandardMaterial({ color: box.color }))
    this.mesh.name = prop.label
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.capture()
    this.previous.copy(this.current)
    this.previousRotation.copy(this.rotation)
  }

  readonly prop: GrabbableProp

  capture() {
    if (!this.prop.body.isValid()) return
    this.previous.copy(this.current)
    this.previousRotation.copy(this.rotation)
    const position = this.prop.body.translation()
    const rotation = this.prop.body.rotation()
    this.current.set(position.x, position.y, position.z)
    this.rotation.set(rotation.x, rotation.y, rotation.z, rotation.w)
  }

  interpolate(alpha: number) {
    this.mesh.position.lerpVectors(this.previous, this.current, alpha)
    this.mesh.quaternion.slerpQuaternions(this.previousRotation, this.rotation, alpha)
  }

  highlight(available: boolean, attached: boolean) {
    this.mesh.material.emissive.setHex(0x9ae5b8)
    this.mesh.material.emissiveIntensity = attached ? 0.23 : available ? 0.12 : 0
  }
}

export class PlaygroundView {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(68, 1, 0.04, 90)
  readonly renderer = new WebGLRenderer({ antialias: true })
  private readonly props: PropView[]
  private readonly propViews = new Map<GrabbableProp, PropView>()
  private readonly sun = new DirectionalLight(0xffedcc, 2)
  private readonly resizeObserver: ResizeObserver

  constructor(container: HTMLElement, props: GrabbableProp[]) {
    const sky = new Color(0xa9c9d6)
    this.scene.background = sky
    this.scene.fog = new Fog(sky, 24, 62)
    this.scene.add(new HemisphereLight(0xf2faff, 0x7b7568, 2.2))

    this.sun.position.set(-9, 18, -7)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    this.sun.shadow.camera.left = -22
    this.sun.shadow.camera.right = 22
    this.sun.shadow.camera.top = 22
    this.sun.shadow.camera.bottom = -22
    this.sun.shadow.camera.far = 50
    this.sun.shadow.normalBias = 0.035
    this.scene.add(this.sun)

    const floor = new Mesh(new PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE),
      new MeshStandardMaterial({ color: 0x85948e }))
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    this.scene.add(floor)
    const grid = new GridHelper(FLOOR_SIZE, FLOOR_SIZE, 0x516261, 0x72807a)
    grid.position.y = 0.008
    this.scene.add(grid)
    for (const box of FIXED_BOXES) {
      const mesh = new Mesh(new BoxGeometry(...box.size), new MeshStandardMaterial({ color: box.color }))
      mesh.position.set(...box.position)
      mesh.receiveShadow = true
      mesh.castShadow = true
      this.scene.add(mesh)
    }

    this.props = props.map((prop, index) => new PropView(prop, PROP_BOXES[index]))
    for (const prop of this.props) {
      this.scene.add(prop.mesh)
      this.propViews.set(prop.prop, prop)
    }

    this.renderer.shadowMap.enabled = true
    this.renderer.domElement.setAttribute('aria-label', 'Pinoy Brawl 3D physics playground')
    container.prepend(this.renderer.domElement)
    const resize = () => {
      const width = Math.max(1, container.clientWidth)
      const height = Math.max(1, container.clientHeight)
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
      this.renderer.setSize(width, height, false)
      this.camera.aspect = width / height
      this.camera.updateProjectionMatrix()
    }
    this.resizeObserver = new ResizeObserver(resize)
    this.resizeObserver.observe(container)
    resize()
  }

  captureProps() {
    for (const prop of this.props) prop.capture()
  }

  prepareProps(alpha: number, left: HandGrabState, right: HandGrabState, carried: GrabbableProp | null) {
    for (const prop of this.props) {
      if (!prop.prop.body.isValid()) {
        prop.mesh.visible = false
        continue
      }
      prop.interpolate(alpha)
      const leftMatch = left.target !== null && 'prop' in left.target && left.target.prop === prop.prop
      const rightMatch = right.target !== null && 'prop' in right.target && right.target.prop === prop.prop
      prop.highlight(leftMatch || rightMatch, prop.prop === carried
        || (leftMatch && left.phase === 'attached') || (rightMatch && right.phase === 'attached'))
    }
  }

  handPoint(target: HandTarget | null, point: Vector3) {
    if (!target) return null
    if ('surface' in target || !target.localPoint) return point.copy(target.point)
    const prop = this.propViews.get(target.prop)
    return prop ? prop.mesh.localToWorld(point.copy(target.localPoint)) : null
  }

  render() {
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.resizeObserver.disconnect()
    const geometries = new Set<BufferGeometry>()
    const materials = new Set<Material>()
    this.scene.traverse((object) => {
      if (object instanceof Mesh || object instanceof GridHelper) {
        geometries.add(object.geometry)
        const material = object.material
        if (Array.isArray(material)) material.forEach((entry) => materials.add(entry))
        else materials.add(material)
      }
    })
    geometries.forEach((geometry) => geometry.dispose())
    materials.forEach((material) => material.dispose())
    this.sun.shadow.dispose()
    this.scene.clear()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
