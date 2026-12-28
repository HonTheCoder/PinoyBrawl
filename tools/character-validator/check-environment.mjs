// Standalone character QA. Read-only GLBs and disposable instances of the existing playground.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { AnimationMixer, Box3, Vector3, MeshBasicMaterial, Triangle, Matrix4, LoopOnce } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { shoulderOrigin, GRAB_REACH_METERS } from '../../src/interactions/PropTargeting.ts'
import RAPIER from '@dimforge/rapier3d-compat'
import { createPhysics, STEP_SECONDS } from '../../src/physics/playgroundPhysics.ts'
import { PlayerController } from '../../src/characters/PlayerController.ts'
import { HybridRagdollView } from '../../src/rendering/HybridRagdollView.ts'
import { StickyHands } from '../../src/interactions/StickyHands.ts'
import { PropCarry } from '../../src/interactions/PropCarry.ts'
import { createVisualContacts } from './visual-contacts/visual-contacts.ts'
import { rosterSpecs } from './roster-specs.mjs'
import { touches } from './contact.mjs'
const [dir, output] = process.argv.slice(2)
assert(dir, 'Pass the extracted roster handoff path')
const roster = JSON.parse(await readFile(resolve(dir, 'reports/roster.json')))
const vec = (...v) => new Vector3(...v)
const mm = (x) => +(x * 1000).toFixed(4)
const hashes = {}
async function load(path, pack = false) {
  const bytes = await readFile(
    pack ? resolve(dir, path) : new URL('../../apps/client/public/assets/' + path, import.meta.url),
  )
  hashes[path] = createHash('sha256').update(bytes).digest('hex')
  if (pack) assert.equal(hashes[path], roster.assetHashes[path])
  // A geometry-only pass. Leave the data on disk intact and avoid a browser texture decoder.
  const loader = new GLTFLoader()
  loader.register(() => ({
    name: 'GeometryOnly',
    loadMaterial: () => Promise.resolve(new MeshBasicMaterial()),
  }))
  const asset = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  asset.scene.updateMatrixWorld(true)
  return asset
}
const point = (o) => o.getWorldPosition(vec())
const meshList = (root) => {
  const list = []
  root.traverse((m) => {
    if (m.isMesh) list.push(m)
  })
  return list
}
const actions = await load('assets/animations/base-actions.glb', true)
const sides = ['Left', 'Right']
async function fighter(f, w) {
  const hero = await load(f.mainFile, true),
    extras = await load(f.extraFile, true)
  const scene = hero.scene
  const slots = w.wardrobe(scene, extras.scene)
  const layer = createVisualContacts(scene)
  const mixer = new AnimationMixer(scene)
  const get = (name) => scene.getObjectByName(name)
  const clips = [...hero.animations, ...actions.animations]
  let active
  function pose(name, u, contact = null) {
    const status = layer.update(contact, () => {
      if (active?.getClip().name !== name) {
        mixer.stopAllAction()
        const clip = clips.find((c) => c.name === name)
        assert(clip, name)
        active = mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play()
        active.clampWhenFinished = true
      }
      active.time = active.getClip().duration * u
      mixer.update(0)
    })
    assert.equal(status, contact ? 'applied' : 'bypassed')
    scene.updateMatrixWorld(true)
  }
  const arms = sides.map((side) => {
    const name = side.toLowerCase()
    const upper = get('draft_' + name + 'UpperArm'),
      lower = get('draft_' + name + 'Forearm'),
      hand = get('draft_' + name + 'Hand'),
      anchor = get(side + 'HandAnchor')
    assert.equal(anchor.parent, hand)
    return {
      upper,
      lower,
      hand,
      anchor,
      reach: lower.position.length() + hand.position.length() + anchor.position.length(),
    }
  })
  return { id: f.id, pose, scene, slots, arms, layer, w }
}
assert.deepEqual(roster.fighters.map((f) => f.id).sort(), Object.keys(rosterSpecs).sort())
const actors = await Promise.all(roster.fighters.map((f) => fighter(f, rosterSpecs[f.id].wardrobe)))
const map = (await load('maps/bulalord_breakdown_furnished.glb')).scene
const spawns = map.children.filter((o) => o.name.startsWith('Spawn_'))
const placements = map.children.filter((o) => o.userData.weapon)
assert.equal(spawns.length, 4)
assert.equal(placements.length, 7)
const tools = []
for (const placed of placements) {
  const id = placed.userData.kind
  const obj = (await load('props/' + id + '.glb')).scene.children[0]
  assert.deepEqual(placed.userData.grip, obj.userData.grip)
  const grip = vec(...obj.userData.grip)
  const points = []
  for (const mesh of meshList(obj)) {
    const a = mesh.geometry.attributes.position
    for (let j = 0; j < a.count; j++)
      points.push(vec().fromBufferAttribute(a, j).applyMatrix4(mesh.matrixWorld).sub(grip))
  }
  assert(points.length)
  tools.push({
    obj,
    id,
    grip,
    worldGrip: placed.localToWorld(grip.clone()),
    points,
    bounds: new Box3().setFromObject(placed, true),
  })
}
const scenery = meshList(map).map((m) => ({ m, box: new Box3().setFromObject(m, true) }))
// Conservative screen using an envelope over all options, sampled over one Idle cycle.
function spawnTest(a) {
  const row = []
  const v = vec(),
    tri = new Triangle()
  for (const spawn of spawns) {
    const box = new Box3()
    a.scene.position.copy(spawn.position)
    a.scene.quaternion.copy(spawn.quaternion).normalize()
    for (let k = 0; k < 16; k++) {
      a.pose('Idle', k / 16)
      for (const mesh of Object.values(a.slots)) {
        for (let j = 0; j < mesh.geometry.attributes.position.count; j++)
          box.expandByPoint(mesh.getVertexPosition(j, v).applyMatrix4(mesh.matrixWorld))
      }
    }
    const floor = box.min.y
    const candidates = []
    const gap = Math.min(
      ...tools.map((t) =>
        vec(
          ...['x', 'y', 'z'].map((k) =>
            Math.max(0, t.bounds.min[k] - box.max[k], box.min[k] - t.bounds.max[k]),
          ),
        ).length(),
      ),
    )
    box.min.y = spawn.position.y + 0.005
    for (const { m, box: b } of scenery) {
      if (!b.intersectsBox(box)) continue
      const {
        index,
        attributes: { position },
      } = m.geometry
      for (let k = 0; k < (index?.count ?? position.count); k += 3) {
        for (const [i, p] of [tri.a, tri.b, tri.c].entries())
          p.fromBufferAttribute(position, index ? index.getX(k + i) : k + i).applyMatrix4(m.matrixWorld)
        if (box.intersectsTriangle(tri)) {
          candidates.push(m.name || m.parent.name)
          break
        }
      }
    }
    row.push({ spawn: spawn.name, minYmm: mm(floor), minimumPickupGapMm: mm(gap), envelopeHits: candidates })
  }
  return row
}
// A grip is a point only. Measure coincidence separately from floor penetration.
// Test the file's unrotated axes as a baseline, with no invented gameplay orientation.
function trialAngles(id, i) {
  const out = i === 0 ? -1 : 1
  return {
    x: id.startsWith('walis') ? 180 : id === 'dos_por_dos' ? 90 : 0,
    z: id.startsWith('walis')
      ? out * 35
      : id === 'hanger'
        ? -out * 38
        : (id === 'tabo' && i === 0) || (id === 'sinturon' && i === 1)
          ? 180
          : 0,
  }
}
function trialRotation(id, i) {
  const { x, z } = trialAngles(id, i)
  return new Matrix4()
    .makeRotationZ((z * Math.PI) / 180)
    .multiply(new Matrix4().makeRotationX((x * Math.PI) / 180))
}

function weaponTest(a) {
  a.scene.position.set(0, 0, 0)
  a.scene.quaternion.identity()
  const tests = []
  for (const [i, { anchor }] of a.arms.entries()) {
    const rows = tools.map((t) => ({
      id: t.id,
      side: sides[i],
      peakError: 0,
      minY: Infinity,
      trialY: Infinity,
      samples: 0,
      angles: trialAngles(t.id, i),
    }))
    for (const kit of [
      a.w.defaultKit,
      Object.fromEntries(Object.entries(a.w.choices).map(([k, ids]) => [k, ids.at(-1)])),
    ]) {
      a.w.dress(a.slots, kit)
      for (const clip of ['Idle', 'Grab' + sides[i], 'Carry', 'Run']) {
        for (let k = 0; k <= 120; k++) {
          a.pose(clip, k / 120)
          const socket = anchor.matrixWorld,
            aim = point(anchor)
          const e = socket.elements
          for (const [j, t] of tools.entries()) {
            const transform = new Matrix4()
              .makeTranslation(-t.grip.x, -t.grip.y, -t.grip.z)
              .premultiply(socket)
            const row = rows[j]
            row.peakError = Math.max(row.peakError, t.grip.clone().applyMatrix4(transform).distanceTo(aim))
            row.samples++
            const trial = socket.clone().multiply(trialRotation(t.id, i))
            const adjusted = trial
              .clone()
              .multiply(new Matrix4().makeTranslation(-t.grip.x, -t.grip.y, -t.grip.z))
            row.peakError = Math.max(row.peakError, t.grip.clone().applyMatrix4(adjusted).distanceTo(aim))
            const m = trial.elements
            for (const p of t.points) {
              const y = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13]
              row.trialY = Math.min(row.trialY, m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13])
              if (y < row.minY) {
                row.minY = y
                row.worstClip = clip
              }
            }
          }
        }
      }
    }
    for (const r of rows) {
      assert(r.peakError < 1e-6 && Number.isFinite(r.minY))
      tests.push({
        weapon: r.id,
        side: r.side,
        samples: r.samples,
        gripErrorMm: mm(r.peakError),
        lowestVertexMm: mm(r.minY),
        worstClip: r.worstClip,
        trialXDeg: r.angles.x,
        trialZDeg: r.angles.z,
        trialLowestMm: mm(r.trialY),
      })
    }
  }
  a.w.dress(a.slots, a.w.defaultKit)
  return tests
}

// Replay the existing physics handoff. The imported fighter is sampled independently
// at the same root. This measures target distances; it does not drive a physical body.
const idle = { forward: 0, right: 0, jump: false, sprint: false }
function hybridTrial(a, hang) {
  const { world, props, surfaces } = createPhysics()
  try {
    const player = new PlayerController(world, true)
    const hands = new StickyHands(world, props, surfaces)
    const h = player.hybrid,
      view = new HybridRagdollView(h)
    let capsule
    world.forEachRigidBody((b) => {
      if (b.isKinematic()) capsule = b
    })
    assert(capsule)
    assert.equal(h.parts.length, 11)
    const start = hang ? vec(1.5, 0.92, 6.91) : vec(0, 0.92, 0)
    capsule.setTranslation(start, true)
    capsule.setNextKinematicTranslation(start)
    world.step()
    player.capturePosition()
    Object.assign(player.previousPosition, player.position)
    const states = [],
      counts = {}
    let joint = 0,
      longest = 0,
      excess = 0,
      latchedExcess = 0,
      total = 0,
      impossible = 0,
      wrist = 0,
      steps = 0,
      runDistance = 0
    a.layer.reset()
    function tick(held = 0, pitch = 0, input = idle) {
      const force = hands.step(
        { held, released: 0, active: true },
        player,
        vec(0, pitch, Math.sqrt(1 - pitch * pitch)),
      )
      player.move(input, 0, force, hands.leftAnchor, hands.rightAnchor, pitch, undefined, undefined, [
        hands.reachingPoint(1),
        hands.reachingPoint(2),
      ])
      hands.rejectSurfaceGrips(h.readRejectedGrips())
      world.step()
      player.capturePosition()
      const mode = h.mode ?? 'Capsule'
      if (states.at(-1) !== mode) states.push(mode)
      counts[mode] = (counts[mode] ?? 0) + 1
      steps++
      const visible = view.update(
        Boolean(h.mode),
        1,
        player.heading,
        STEP_SECONDS,
        player.recoveryPosition,
        h.recoveryBlend,
        null,
      )
      assert.equal(visible, Boolean(h.mode))
      assert.equal(capsule.isEnabled(), !visible)
      a.scene.position.copy(player.position)
      a.scene.rotation.y = player.heading
      if (visible) {
        view.root.updateMatrixWorld(true)
        for (const mesh of view.root.children) assert(mesh.matrixWorld.elements.every(Number.isFinite))
        joint = Math.max(joint, h.articulationError())
        const clip =
          h.mode === 'Hanging' ? 'LedgeHang' : h.mode === 'Recovering' ? 'GetUpFaceUp' : 'AirborneFall'
        a.pose(clip, h.mode === 'Recovering' ? h.recoveryBlend : (steps / 80) % 1)
        for (const [i, side] of [1, -1].entries()) {
          const span = h.wrist(side, vec()).distanceTo(h.shoulder(side, vec()))
          const over = span - a.arms[i].reach
          longest = Math.max(longest, span)
          excess = Math.max(excess, over)
          if (h.grips[i]) latchedExcess = Math.max(latchedExcess, over)
          if (over > 0.001) impossible++
          total++
        }
      } else {
        const moving = player.speed > 0.01
        runDistance += Math.hypot(
          player.position.x - player.previousPosition.x,
          player.position.z - player.previousPosition.z,
        )
        const cycles = runDistance / 1.9
        a.pose(moving ? 'Run' : 'Idle', moving ? cycles % 1 : 0, {
          timeSeconds: steps * STEP_SECONDS,
          groundY: 0,
          runCycles: cycles,
          runWeight: moving ? 1 : 0,
        })
      }
      for (const arm of a.arms) assert(arm.anchor.matrixWorld.elements.every(Number.isFinite))
    }
    if (hang) {
      for (let i = 0; i < 16; i++) tick(1, 0.72)
      assert.equal(h.mode, 'Hanging')
      for (let i = 0; i < 105; i++) tick(1, -0.88)
      for (let i = 0; i < 22; i++) tick(1, -0.88, { ...idle, right: 1 })
      assert(h.grips[0])
      wrist = h.wristError()
      assert(wrist < 0.08)
      tick()
      assert.equal(h.mode, 'Falling')
    } else {
      for (let i = 0; i < 20; i++) tick(0, 0, { ...idle, forward: 1 })
      assert(player.knockDown(vec(0.8, 0.3, -1.5)))
      assert.equal(h.mode, 'Knockdown')
    }
    for (let i = 0; i < 240 && h.mode; i++) tick()
    assert.equal(h.mode, null)
    assert(player.grounded)
    assert(states.includes('Recovering'))
    for (let i = 0; i < 22; i++) tick(0, 0, { ...idle, right: -1 })
    assert(player.speed > 0.5)
    a.layer.reset()
    return {
      states,
      counts,
      peakJointErrorMm: mm(joint),
      wristAtSwingEndMm: hang ? mm(wrist) : null,
      maxShoulderToWristMm: mm(longest),
      visualUpperArmToSocketLimitMm: mm(a.arms[0].reach),
      shoulderAlignedExcessMm: mm(excess),
      latchedExcessMm: mm(latchedExcess),
      unreachableArmSamples: impossible,
      totalArmSamples: total,
    }
  } finally {
    world.free()
  }
}

// Pickup feasibility probe only. Resize one disposable test crate to the
// unrotated geometry bounds of each model. No game prop registration or new
// collider implementation. The generic two-hand F action owns all targeting.
function pickupTrial(a, tool, distance) {
  const { world, props } = createPhysics()
  try {
    const fixture = props.find((p) => p.label === 'Center crate')
    const size = new Box3().setFromPoints(tool.points).getSize(vec())
    fixture.collider.setHalfExtents(size.clone().multiplyScalar(0.5))
    fixture.body.setTranslation(vec(0, size.y / 2, distance), true)
    world.step()
    const carry = new PropCarry(world, [fixture])
    const player = { position: vec(), previousPosition: vec(), heading: 0 }
    const input = { heldSeconds: null, releasedSeconds: null, cancelled: false }
    const aim = vec(0, size.y / 2 - 1.38, distance).normalize()
    const required = Math.max(
      ...[1, -1].map((side) => {
        const origin = shoulderOrigin(vec(), player.position, 0, side)
        return origin.distanceTo(fixture.collider.projectPoint(origin, false).point)
      }),
    )
    const tap = { ...input, releasedSeconds: 0.04 }
    carry.step(tap, true, 0, player, aim)
    const picked = carry.state.prop === fixture
    let samples = 0,
      over = 0,
      missing = 0
    if (picked) {
      a.scene.position.set(0, 0, 0)
      a.scene.quaternion.identity()
      for (let k = 0; k < 60; k++) {
        world.step()
        carry.step(input, true, 0, player, aim)
        a.pose(
          'Carry',
          (k * STEP_SECONDS) / actions.animations.find((clip) => clip.name === 'Carry').duration,
        )
        for (const [j, target] of [carry.leftTarget, carry.rightTarget].entries()) {
          if (!target) {
            missing++
            continue
          }
          const arm = a.arms[j]
          over = Math.max(over, point(arm.upper).distanceTo(target.point) - arm.reach)
          samples++
        }
      }
      if (carry.state.prop) carry.step(tap, true, 0, player, aim)
    }
    return {
      weapon: tool.id,
      distance,
      minimumReachMm: mm(required),
      reachBudgetMm: mm(GRAB_REACH_METERS),
      fixtureMassKg: +fixture.body.mass().toFixed(3),
      picked,
      fittedSamples: samples,
      missingSamples: missing,
      peakReachExcessMm: mm(over),
      released: picked && carry.state.prop === null,
      reason: carry.state.releaseReason,
    }
  } finally {
    world.free()
  }
}

function partition(faces) {
  const bounds = new Box3()
  if (faces.length <= 24) return { bounds, faces }
  for (const f of faces) bounds.expandByPoint(f.triangle.a)
  const extent = bounds.getSize(new Vector3())
  const axis = extent.x > extent.y && extent.x > extent.z ? 'x' : extent.y > extent.z ? 'y' : 'z'
  faces.sort((a, b) => a.triangle.a[axis] - b.triangle.a[axis])
  const mid = Math.floor(faces.length / 2)
  return { bounds, left: partition(faces.slice(0, mid)), right: partition(faces.slice(mid)) }
}
function refit(node) {
  if (!node.faces) {
    node.bounds.copy(refit(node.left)).union(refit(node.right))
  } else {
    node.bounds.makeEmpty()
    for (const f of node.faces) node.bounds.union(f.box)
  }
  return node.bounds
}
function intersects(a, b) {
  if (!a.bounds.intersectsBox(b.bounds)) return false
  if (!a.faces) return intersects(b, a.left) || intersects(b, a.right)
  if (!b.faces) return intersects(a, b.left) || intersects(a, b.right)
  return touches(a, b)
}

// Refit a triangle hierarchy in socket space. Exclude faces influenced by the
// holding hand and its accessories. All other wardrobe meshes are tested together.
function surface(mesh, hand = null) {
  const { index, attributes: a } = mesh.geometry
  const src = Array.from({ length: a.position.count }, (_, i) => vec().fromBufferAttribute(a.position, i))
  const points = src.map((v) => v.clone())
  const attached = hand
    ? src.map((_, i) =>
        [0, 1, 2, 3].some(
          (j) =>
            a.skinWeight.getComponent(i, j) > 0 &&
            mesh.skeleton.bones[a.skinIndex.getComponent(i, j)] === hand,
        ),
      )
    : []
  const faces = []
  for (let k = 0; k < (index?.count ?? src.length); k += 3) {
    const ids = [k, k + 1, k + 2].map((i) => (index ? index.getX(i) : i))
    if (ids.some((i) => attached[i])) continue
    const triangle = new Triangle(...ids.map((i) => points[i]))
    faces.push({ triangle, box: new Box3() })
  }
  const tree = partition(faces)
  return {
    name: mesh.name,
    tree,
    update(transform) {
      const m = new Matrix4().multiplyMatrices(transform, mesh.matrixWorld)
      for (let k = 0; k < src.length; k++) {
        if (hand) mesh.getVertexPosition(k, points[k])
        else points[k].copy(src[k])
        points[k].applyMatrix4(m)
      }
      for (const f of faces) f.box.setFromPoints([f.triangle.a, f.triangle.b, f.triangle.c])
      refit(tree)
    },
  }
}
function screen(a, i) {
  const skin = Object.values(a.slots).map((m) => surface(m, a.arms[i].hand))
  const shapes = tools.map((t) => {
    const rotation = trialRotation(t.id, i).multiply(
      new Matrix4().makeTranslation(-t.grip.x, -t.grip.y, -t.grip.z),
    )
    const parts = meshList(t.obj).map((m) => surface(m))
    for (const p of parts) p.update(rotation)
    return { id: t.id, parts, contacts: new Set(), frames: 0 }
  })
  for (const clip of ['Idle', 'Grab' + sides[i], 'Carry', 'Run'])
    for (let k = 0; k <= 60; k++) {
      a.pose(clip, k / 60)
      const inv = a.arms[i].anchor.matrixWorld.clone().invert()
      for (const s of skin) s.update(inv)
      for (const item of shapes) {
        let hit = false
        for (const s of skin)
          if (item.parts.some((p) => intersects(s.tree, p.tree))) {
            hit = true
            item.contacts.add(s.name)
          }
        if (hit) item.frames++
      }
    }
  return shapes.map((r) => ({
    id: r.id,
    side: sides[i],
    checked: 244,
    hits: r.frames,
    parts: [...r.contacts],
  }))
}

await RAPIER.init()
const results = []
for (const a of actors) {
  const starts = spawnTest(a)
  const anchors = weaponTest(a)
  const knockdown = hybridTrial(a, false),
    hang = hybridTrial(a, true)
  const pickup = tools.flatMap((tool) => [0.7, 1.05].map((d) => pickupTrial(a, tool, d)))
  // Ground-level reach to the actual placed grip from a reproducible +Z approach.
  const placedGrips = tools.flatMap((tool) =>
    [0.7, 1.05].map((distance) => {
      const feet = tool.worldGrip.clone()
      feet.y = 0
      feet.z -= distance
      a.scene.position.copy(feet)
      a.scene.quaternion.identity()
      a.pose('GrabTwo', 1)
      const shoulderDistances = [1, -1].map((side) =>
        shoulderOrigin(vec(), feet, 0, side).distanceTo(tool.worldGrip),
      )
      return {
        weapon: tool.id,
        distance,
        gripHeightMm: mm(tool.worldGrip.y),
        requiredMm: mm(Math.max(...shoulderDistances)),
        withinPhysicsReach: Math.max(...shoulderDistances) <= GRAB_REACH_METERS,
        visualExcessMm: a.arms.map((arm) =>
          mm(Math.max(0, point(arm.upper).distanceTo(tool.worldGrip) - arm.reach)),
        ),
      }
    }),
  )
  const collisions = [...screen(a, 0), ...screen(a, 1)]
  console.log(
    'Contact flags',
    collisions.filter((c) => c.hits),
  )
  const result = { id: a.id, starts, anchors, knockdown, hang, pickup, placedGrips, collisions }
  results.push(result)
  console.log(
    a.id,
    starts.map((s) => s.envelopeHits),
    'minimum pickup gap (mm)',
    Math.min(...starts.map((s) => s.minimumPickupGapMm)),
  )
  console.log('Shoulder-aligned excess during a latched hang (mm)', hang.latchedExcessMm)
  console.log('Test pickup success', pickup.filter((p) => p.picked).length, '/', pickup.length)
  console.log(
    'Socket axes below floor',
    anchors.filter((r) => r.lowestVertexMm < 0).length,
    'trial',
    anchors.filter((r) => r.trialLowestMm < 0).length,
  )
}
assert.equal(results.length, 4)
for (const result of results.slice(1)) {
  for (const key of ['anchors', 'pickup', 'knockdown', 'hang', 'placedGrips'])
    assert.deepEqual(result[key], results[0][key], key)
}
for (const r of results) {
  assert.equal(r.collisions.length, 14)
  assert(r.collisions.every((c) => c.checked === 244 && c.hits === 0), r.id + ' trial weapon contact')
  assert(
    r.starts.every(
      (s) => s.envelopeHits.length === 0 && s.minimumPickupGapMm > 0 && Math.abs(s.minYmm) < 0.5,
    ),
    r.id + ' spawn check',
  )
  assert(
    r.anchors.every((s) => s.trialLowestMm >= 0),
    r.id + ' trial floor check',
  )
}
if (output) await writeFile(output, JSON.stringify({ hashes, results }, null, 2) + '\n')
