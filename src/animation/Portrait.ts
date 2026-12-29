import { BufferAttribute, CanvasTexture, MeshStandardMaterial, SkinnedMesh, SRGBColorSpace } from 'three'
import type { BufferGeometry, Group } from 'three'

// Bind-space landmarks in millimetres. A single paint layer follows the
// original cheek and forehead surface, including in profile and ragdoll.
const designs = {
  Nani:         { eye: 248, brow: '#271c34', iris: '#9b4829', lid: '#301828', mouth: 380, angle: .105 },
  BulalordBody: { eye: 230, brow: '#221b32', iris: '#914124', lid: '#341827', mouth: 376, angle: .035 },
  Buni:         { eye: 235, brow: '#572137', iris: '#be5846', lid: '#39152b', mouth: 373, angle: .13 },
  Nice:         { eye: 246, brow: '#483155', iris: '#a84663', lid: '#26142e', mouth: 372, angle: .175 },
}
type Look = keyof typeof designs
const paint = new Map<Look, CanvasTexture>()

function artwork(name: Look) {
  const cached = paint.get(name)
  if (cached) return cached
  const d = designs[name]
  const boxer = name === 'Nani', cook = name === 'BulalordBody', diva = name === 'Nice'
  const lashes = !boxer && !cook
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')!
  c.scale(1024 / 600,1024 / 600)
  c.translate(300,0)
  type Fill = string | CanvasGradient
  function oval(x: number,y: number,w: number,h: number,fill: Fill) {
    c.beginPath()
    c.ellipse(x,y,w,h,0,0,Math.PI*2)
    c.fillStyle = fill
    c.fill()
  }
  function shape(path: string, fill: Fill) {
    c.fillStyle = fill
    c.fill(new Path2D(path))
  }
  function shade(y: number, end: number, a: string, b: string) {
    const g = c.createLinearGradient(0,y,0,end)
    g.addColorStop(0,a)
    g.addColorStop(1,b)
    return g
  }
  function soft(x: number,y: number,w: number,h: number,tint: string) {
    c.save()
    c.translate(x,y)
    c.scale(w,h)
    const glow = c.createRadialGradient(0,0,0,0,0,1)
    glow.addColorStop(0,tint)
    glow.addColorStop(1,tint.slice(0,7)+'00')
    oval(0,0,1,1,glow)
    c.restore()
  }
  for (const side of [-1,1]) {
    c.save()
    c.scale(side,1)
    const y = d.eye + (cook ? -5 * side : 0)
    soft(190, y+68,91,47, lashes ? '#e639558c' : '#ec502f62')
    soft(126,y-28,121,82,'#75203178')
    if (diva && side < 0) shape('M210 283 Q212 301 227 303 Q212 306 210 321 Q206 306 192 303 Q207 301 210 283','#fff4d7')
    if (name === 'Buni') for (const j of [0,1,2]) oval(175+j*16,306-j%2*8,3.5,3,'#83302ecc')
    if (boxer) for (const j of [0,1]) {
      c.save()
      c.translate(189+17*j,307-4*j)
      c.rotate(.47)
      oval(0,0,3,10,'#862d26ac')
      c.restore()
    }
    c.translate(cook ? 123 : 128,y)
    c.rotate(-d.angle)
    if (lashes) shape('M-78 -9 C-53 -98 56 -106 93 -39 Q62 -38 65 -16Z',
      shade(-87,-15,diva ? '#8641a800' : '#ad223000',diva ? '#8023b6' : '#bb2855'))
    const eye = new Path2D(boxer ? 'M-68 5 C-65 -62 47 -80 65 -19 C78 29 36 55 -9 54 Q-65 52 -68 5Z'
      : 'M-69 7 C-72 -67 47 -77 66 -14 C81 35 36 57 -7 56 C-45 55 -66 39 -69 7Z')
    c.save()
    c.clip(eye)
    c.fillStyle = shade(-47,38,'#c5a49d','#fff8e5')
    c.fillRect(-80,-62,160,130)
    oval(-10,0,47,56,d.lid)
    oval(-10,1,43.5,52,shade(-17,49,'#24152a',d.iris))
    oval(-11,-7,32,39,'#190f25')
    oval(-12-side*15,-22,12,13,'#fffef4')
    oval(-11+side*14,-7,4.5,4.5,'#fffbeb')
    shape('M-36 30 Q-8 48 18 25 Q2 52 -27 42Z',diva ? '#ff929a' : '#ffba51')
    c.restore()
    c.lineWidth = 3
    c.strokeStyle = '#69212abd'
    c.stroke(eye)
    shape('M-69 10 C-74 -63 35 -81 66 -34 L78 -11 L66 9 C63 -56 -43 -63 -69 10Z',d.lid)
    if (lashes) shape('M-61 -20 Q-17 -76 55 -45 Q77 -38 94 -62 Q92 -38 77 -31 L103 -39 Q94 -16 68 -11 Q41 -67 -61 -20Z',d.lid)
    c.restore()
    c.save()
    c.scale(side,1)
    c.translate(0,d.eye - (cook && side > 0 ? 28 : 0) - (boxer && side > 0 ? 10 : 0))
    const arch = boxer ? 'M34 -55 C91 -74 167 -141 224 -86 Q194 -102 145 -75 C82 -43 49 -36 34 -55Z'
      : cook ? 'M32 -74 C69 -112 180 -106 227 -62 Q175 -84 95 -73 Q44 -61 32 -74Z'
      : 'M40 -71 Q124 -153 224 -76 C139 -112 96 -76 60 -67 Q43 -64 40 -71Z'
    c.save()
    if (boxer && side === 1) c.clip(new Path2D('M0 -160H154L128 0H0Z M164 -160H260V0H138Z'))
    shape(arch,d.brow)
    c.restore()
    c.restore()
  }
  const nose = d.eye + 46
  c.save()
  c.translate(0,nose)
  soft(0,6,47,23,'#922f298a')
  shape('M-29 0 Q-3 18 28 -1 Q12 19 -4 14 Q-20 12 -29 0Z','#8f382bba')
  soft(-6,-8,29,12,'#ffcc8dbf')
  if (boxer) {
    c.rotate(-.045)
    c.beginPath()
    c.roundRect(-50,-11,100,19,6)
    c.fillStyle = shade(-11,9,'#ffe3ad','#e5a56c')
    c.fill()
    for (const x of [-39,-31,31,39]) oval(x,-2,1.7,2,'#aa603d')
  }
  c.restore()
  c.translate(0,d.mouth)
  const smile = cook ? 'M-84 -2 C-59 -6 -37 -25 9 -27 Q55 -27 83 -3 C62 58 -41 61 -84 -2Z'
    : boxer ? 'M-116 -9 C-66 3 57 -7 114 -28 C82 47 -55 54 -116 -9Z'
    : 'M-97 -7 Q-32 -8 3 -10 Q70 -12 95 -24 C61 39 -50 39 -97 -7Z'
  if (lashes) shape('M-108 -12 Q-54 -10 -10 -22 Q0 -22 9 -19 Q24 -26 38 -22 L105 -28 Q62 35 9 34 Q-50 36 -108 -12Z',
    shade(-22,34,'#9c1741','#e13d58'))
  shape(smile,'#44152b')
  c.clip(new Path2D(smile))
  if (cook) {
    shape('M-80 -10 Q-22 -40 85 -17 L63 2 Q0 -7 -61 7Z','#fff6db')
    oval(9,40,46,21,'#eb605d')
  } else {
    shape('M-112 -21 Q33 -50 111 -34 C83 4 -43 20 -88 0Z','#fff7dc')
    oval(1,40,48,17,'#ee6662')
  }
  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  paint.set(name,texture)
  return texture
}

// The four GLBs merge separate closed sculpts into one skinned mesh.
// Find connected components once, before the shared geometry is uploaded.
// Keep the original head, ear, costume and hair vertices. Only the small
// facial overlays sitting entirely in front of the cheek are omitted.
export function prepareSurface(geometry: BufferGeometry) {
  if (geometry.hasAttribute('portrait')) return
  const pos = geometry.getAttribute('position')
  const idx = geometry.getIndex()!
  const group = Int32Array.from({length:pos.count}, (_,i) => i)
  const root = (i: number) => {
    while (group[i] !== i) i = group[i] = group[group[i]]
    return i
  }
  for (let i=0; i<idx.count; i+=3) {
    const owner = root(idx.getX(i))
    group[root(idx.getX(i+1))] = owner
    group[root(idx.getX(i+2))] = owner
  }
  const bounds = new Map<number,{ low: number; high: number; near: number; far: number; width: number }>()
  for (let i=0; i<pos.count; i++) {
    const key = root(i), y = pos.getY(i), z = pos.getZ(i)
    const r = bounds.get(key) ?? { low:y,high:y,near:z,far:z,width:0 }
    r.low = Math.min(r.low,y)
    r.high = Math.max(r.high,y)
    r.near = Math.min(r.near,z)
    r.far = Math.max(r.far,z)
    r.width = Math.max(r.width, Math.abs(pos.getX(i)))
    bounds.set(key,r)
  }
  const excluded = new Set<number>()
  let head = -1
  for (const [key,r] of bounds) {
    if (r.low > 1.07 && r.low < 1.11 && r.high > 1.59 && r.near < -.2 && r.far > .24) head = key
    if (r.near > .14 && r.high < 1.51 && r.low > 1.1 && r.width < .276) excluded.add(key)
  }
  if (head < 0 || excluded.size < 20) return
  const kept = []
  for (let i=0; i<idx.count; i+=3) {
    if (!excluded.has(root(idx.getX(i)))) kept.push(idx.getX(i),idx.getX(i+1),idx.getX(i+2))
  }
  const points = new BufferAttribute(new Float32Array(pos.count * 3),3)
  for (let i=0; i<pos.count; i++) if (root(i) === head) {
    points.setXYZ(i, pos.getX(i)*1000, 1580 - pos.getY(i)*1000, pos.getZ(i)*1000)
  }
  geometry.setIndex(kept)
  geometry.setAttribute('portrait',points)
}

// Separate uniforms per fighter. Mirror matches share the authored ink
// but can blink, react and speak independently without rebuilding a texture.
export function dressFace(scene: Group) {
  const mesh = scene.getObjectByProperty('isSkinnedMesh',true)
  if (!(mesh instanceof SkinnedMesh) || !(mesh.material instanceof MeshStandardMaterial)) return
  const name = mesh.name as Look
  if (!Object.hasOwn(designs,name)) return
  prepareSurface(mesh.geometry)
  if (!mesh.geometry.hasAttribute('portrait')) return
  const mat = mesh.material = mesh.material.clone()
  const speech = {value:0}, blink = {value:0}, eye = {value:designs[name].eye}
  const image = artwork(name)
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { inkMap: { value:image }, speech, blink, eye })
    shader.vertexShader = 'attribute vec3 portrait; varying vec3 face;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nface = portrait;')
    shader.fragmentShader = `
      varying vec3 face;
      uniform sampler2D inkMap;
      uniform float speech, blink, eye;
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      if (face.z > 95.) {
        vec2 p = face.xy;
        float lid = smoothstep(42., 73., abs(p.x)) * (1. - smoothstep(204.,246.,abs(p.x)));
        float squeeze = (1. - smoothstep(56.,93.,abs(p.y-eye))) * blink * lid;
        float jaw = smoothstep(350.,390.,p.y) * (1. - smoothstep(75.,138.,abs(p.x))) * speech;
        p.y -= jaw * 21.;
        p.x *= 1. + jaw * .16;
        vec4 ink = texture2D(inkMap, (p + vec2(300.,0.)) / 600.);
        float crease = abs(p.y-eye-9.+.003*pow(abs(abs(p.x)-127.),2.));
        float lash = (1. - smoothstep(2.,6.,crease)) * lid;
        ink = mix(ink, vec4(.032,.008,.016,lash),squeeze);
        diffuseColor.rgb = mix(diffuseColor.rgb,ink.rgb,ink.a);
      }
    `)
  }
  let age = name.length * .37
  return {
    tick(dt: number) {
      age += dt
      const t = age % 4.27
      blink.value = Math.max(0,Math.min(1,1.8-Math.abs(t-2)*20))
      speech.value = 0
    },
    speak(value: number) { speech.value = value },
    dispose() { mat.dispose() },
  }
}
