import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three'
import type { ActiveBody } from './ActiveBody.ts'
import type { Block } from './Course.ts'

const navy = '#17364b',
  teal = '#078c90',
  yellow = '#ffcf35',
  orange = '#eb5527'
const paper = '#fff7d7'

function print(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function floor() {
  return print(2048, 2048, (c) => {
    c.fillStyle = '#59acaa'
    c.fillRect(0, 0, 2048, 2048)
    c.translate(1024, 1024)
    c.scale(2048 / 22, 2048 / 22)
    c.fillStyle = '#32888e'
    c.fillRect(-3.2, -6, 6.4, 15)
    c.fillStyle = '#31757f'
    c.fillRect(-3.2, -6, 6.4, 3.25)
    for (let i = -10; i <= 10; i++) {
      c.fillStyle = '#123f5117'
      c.fillRect(i, -11, 0.015, 22)
      c.fillRect(-11, i, 22, 0.015)
    }
    c.lineWidth = 0.046
    c.strokeStyle = '#e5f5db'
    c.strokeRect(-8, -8, 16, 16)
    c.strokeRect(-3.18, -6, 6.36, 15)
    c.beginPath()
    c.arc(0, 0, 1.48, 0, 2 * Math.PI)
    c.stroke()
    for (const sign of [-1, 1]) {
      for (let i = -5; i <= 7; i++) {
        c.fillStyle = paper
        c.fillRect(sign * 2.96, i, 0.15, 0.045)
      }
      c.strokeRect(sign * 5.6 - 1.78, -4, 3.56, 4)
    }
    c.fillStyle = yellow
    for (const z of [-2.58, -2.02]) {
      c.beginPath()
      c.moveTo(-0.46, z + 0.19)
      c.lineTo(0, z - 0.08)
      c.lineTo(0.46, z + 0.19)
      c.lineTo(0.46, z + 0.31)
      c.lineTo(0, z + 0.04)
      c.lineTo(-0.46, z + 0.31)
      c.fill()
    }
  })
}

function panel(text: string, number: string, color: string) {
  return print(1024, 608, (c) => {
    c.fillStyle = color
    c.fillRect(0, 0, 1024, 608)
    for (let x = 0; x < 1024; x += 128) {
      c.fillStyle = '#301e1922'
      c.fillRect(x, 0, 3, 608)
      for (const y of [32, 574]) {
        c.fillStyle = '#331e1944'
        c.fillRect(x + 15, y, 6, 6)
      }
    }
    c.save()
    c.translate(515, 600)
    c.fillStyle = '#ffde6038'
    for (let i = 0; i < 12; i++) {
      c.rotate(Math.PI / 6)
      c.beginPath()
      c.moveTo(0, 0)
      c.lineTo(-85, -780)
      c.lineTo(85, -780)
      c.fill()
    }
    c.restore()
    c.fillStyle = navy
    c.fillRect(0, 0, 1024, 18)
    c.fillRect(0, 574, 1024, 34)
    c.fillStyle = yellow
    for (let i = -1; i < 22; i++) {
      c.beginPath()
      c.moveTo(i * 52, 608)
      c.lineTo(i * 52 + 23, 574)
      c.lineTo(i * 52 + 48, 574)
      c.lineTo(i * 52 + 25, 608)
      c.fill()
    }
    c.textAlign = 'center'
    c.font = 'italic 1000 178px Arial'
    c.fillStyle = navy
    c.fillText(number, 510, 249)
    c.fillStyle = paper
    c.fillText(number, 515, 242)
    c.font = '900 42px Arial'
    c.fillStyle = navy
    c.fillRect(340, 272, 344, 68)
    c.fillStyle = paper
    c.fillText(text, 512, 322)
    for (let i = 1; i <= 7; i++) {
      c.fillStyle = paper
      const y = 608 - i * 80
      for (const x of [28, 922]) c.fillRect(x, y, 74, 5)
    }
    c.strokeStyle = '#fff3bb'
    c.lineWidth = 12
    for (const x of [244, 780])
      for (const y of [386, 425, 464]) {
        c.beginPath()
        c.moveTo(x - 33, y)
        c.lineTo(x, y - 20)
        c.lineTo(x + 33, y)
        c.stroke()
      }
  })
}

export class Court {
  readonly renderer = new WebGLRenderer({ antialias: true })
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(68, 1, 0.04, 95)
  private readonly props: { block: Block; mesh: Mesh; previous: Quaternion }[] = []
  private readonly geometry = new BoxGeometry()
  private readonly materials = new Map<string, MeshStandardMaterial>()

  private box(color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    let material = this.materials.get(color)
    if (!material) {
      material = new MeshStandardMaterial({ color })
      this.materials.set(color, material)
    }
    const mesh = new Mesh(this.geometry, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.receiveShadow = true
    mesh.castShadow = true
    this.scene.add(mesh)
    return mesh
  }

  private readonly current = new Quaternion()

  constructor(lab: ActiveBody, root: HTMLElement) {
    const { scene, renderer } = this
    root.append(renderer.domElement)
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    scene.background = new Color('#9fdff6')
    scene.fog = new Fog('#c3ebf4', 13, 42)
    scene.add(new HemisphereLight(0xfff9ee, 0x9db7dc, 1.85))
    const light = new DirectionalLight(0xffe5bd, 2.1)
    light.position.set(-7, 13, -6)
    light.castShadow = true
    light.shadow.mapSize.set(1536, 1536)
    Object.assign(light.shadow.camera, { left: -12, right: 12, bottom: -12, top: 12 })
    light.shadow.normalBias = 0.018
    scene.add(light)
    for (const block of lab.blocks) {
      const { kind, size, start } = block
      const color =
        kind === 'wall'
          ? start.x === 0
            ? orange
            : teal
          : kind === 'box'
            ? start.x > 0
              ? yellow
              : '#cf5743'
            : kind === 'boundary' || size.z > 5
              ? navy
              : '#f5ad24'
      const mesh = this.box(color, ...start.toArray(), ...size.toArray())
      if (kind === 'floor') {
        const mat = new MeshStandardMaterial({ map: floor() })
        mesh.material = mat
      }
      if (kind === 'wall') {
        const map = start.x === 0 ? panel('AKYAT', '01', orange) : panel('TALON', '02', teal)
        const face = new Mesh(new PlaneGeometry(size.x, size.y), new MeshStandardMaterial({ map }))
        face.position.copy(start)
        face.position.z -= size.z / 2 + 0.003
        face.rotation.y = Math.PI
        face.receiveShadow = true
        scene.add(face)
      }
      if (kind === 'box') {
        this.props.push({ block, mesh, previous: new Quaternion() })
        const band = new Mesh(new BoxGeometry(1.005, 0.15, 1.005), new MeshStandardMaterial({ color: navy }))
        mesh.add(band)
      }
      if (kind === 'boundary') this.box('#ebaa39', start.x, 2.02, start.z, size.x, 0.05, size.z)
    }
    for (let i = 0; i < 32; i++) {
      const a = (2 * Math.PI * i) / 32,
        h = 3 + Math.sin(i * 12.9) * 2 + (i % 6)
      const x = Math.cos(a) * 22,
        z = Math.sin(a) * 22
      this.box(['#97aabb', '#deaa88', '#e2d6c9', '#79a6a8'][i % 4], x, h / 2, z, 4, h, 4)
      this.box('#516475', x, h, z, 4.2, 0.18, 4.2)
      for (let j = 0; j < 3; j++) this.box('#597787', x - 1.24 + j * 1.18, h - 0.9, z - 2.01, 0.76, 0.83, 0.035)
    }
    for (const z of [6, -7]) {
      const colors = [orange, yellow, teal, paper]
      for (let i = 0; i < 30; i++) {
        const x = -11 + i * 0.75
        const y = (n: number) => 4.8 + 0.015 * n * n
        const flag = new BufferGeometry()
        flag.setAttribute(
          'position',
          new Float32BufferAttribute([x, y(x), z, x + 0.75, y(x + 0.75), z, x + 0.34, y(x) - 0.61, z], 3),
        )
        scene.add(new Mesh(flag, new MeshBasicMaterial({ color: colors[i % 4], side: DoubleSide })))
      }
    }
  }

  resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5))
    this.renderer.setSize(innerWidth, innerHeight)
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
  }

  capture() {
    for (const p of this.props) p.previous.copy(p.block.body.rotation())
  }

  render(alpha: number) {
    for (const { block, mesh, previous } of this.props) {
      mesh.position.lerpVectors(block.previous, block.body.translation(), alpha)
      mesh.quaternion.copy(previous).slerp(this.current.copy(block.body.rotation()), alpha)
    }
    this.renderer.render(this.scene, this.camera)
  }
}
