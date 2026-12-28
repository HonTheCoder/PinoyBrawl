// Usage: node --experimental-strip-types tools/character-validator/check-gait.mjs
// The existing playground runs only in memory. No bones or game files are modified.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { AnimationMixer, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import RAPIER from '@dimforge/rapier3d-compat'
import { PlayerController, WALK_SPEED } from '../../src/characters/PlayerController.ts'
import { createPhysics, STEP_SECONDS } from '../../src/physics/playgroundPhysics.ts'
import { walkTiming } from '../../assets-source/characters/base_humanoid/animations/walk.mjs'

import { checkRun, replayRun } from './run-validation.mjs'
import { runTiming } from '../../assets-source/characters/base_humanoid/animations/run.mjs'
const handoff = process.argv.includes('--handoff')
const withRun = handoff || process.argv.includes('--run')
const asset = handoff ? 'base-humanoid.glb' : withRun ? 'base-motion-run.glb' : 'base-motion.glb'
const review = new URL('../../assets-source/characters/base_humanoid/review/', import.meta.url)
const assetFolder = handoff ? new URL('../../apps/client/public/assets/characters/', import.meta.url) : review
const bytes = await readFile(new URL(asset, assetFolder))
const { scene, animations } = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  '',
)
const mixer = new AnimationMixer(scene)
const body = scene.getObjectByName('DraftBody')
const [idle, walk, run] = animations
assert.deepEqual(
  animations.map((c) => c.name),
  withRun ? ['Idle', 'Walk', 'Run'] : ['Idle', 'Walk'],
)
const duration = walk.duration,
  stance = walkTiming.stance * duration
const sides = ['left', 'right']
const anchor = (s) => scene.getObjectByName(s === 'left' ? 'LeftHandAnchor' : 'RightHandAnchor')
for (const s of sides) assert.equal(anchor(s).parent.name, 'draft_' + s + 'Hand')
const bindRoot = scene.getObjectByName('draft_root')
scene.updateMatrixWorld(true)
const bind = bindRoot.matrixWorld.clone()
const v = new Vector3()
const { position, skinIndex, skinWeight } = body.geometry.attributes
// Locate the flat sole by rest height and actual joint ownership, without
// assuming the GLB preserves the source mesh's vertex ordering.
const soles = sides.map((side) => {
  const id = body.skeleton.bones.findIndex((b) => b.name === 'draft_' + side + 'Foot')
  assert(id >= 0)
  const ids = []
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(position.getY(i)) < 1e-6 && skinIndex.getX(i) === id && skinWeight.getX(i) === 1) ids.push(i)
  }
  assert(ids.length >= 10)
  return ids
})
function sample(t) {
  mixer.setTime(t)
  scene.updateMatrixWorld(true)
  assert(bindRoot.matrixWorld.equals(bind), 'Unexpected root motion')
}
function start(clip) {
  mixer.stopAllAction()
  mixer.clipAction(clip).reset().play()
}
function sole(i) {
  const center = new Vector3()
  let minY = Infinity,
    maxY = -Infinity
  for (const index of soles[i]) {
    body.getVertexPosition(index, v)
    center.add(v)
    minY = Math.min(minY, v.y)
    maxY = Math.max(maxY, v.y)
  }
  center.divideScalar(soles[i].length)
  return { ...center, minY, maxY }
}
const horizontal = (a, b) => Math.hypot(b.x - a.x, b.z - a.z)
const round = (n) => Number(n.toFixed(7))
const clipChecks = []
for (const clip of animations) {
  assert(clip.validate())
  assert.equal(clip.tracks.length, 20)
  for (const track of clip.tracks) {
    const width = track.getValueSize()
    assert.deepEqual(track.values.slice(0, width), track.values.slice(-width))
    assert(track.name === 'draft_pelvis.position' || /^draft_(?!root)\w+\.quaternion$/.test(track.name))
    for (let i = 0; i < track.times.length; i++) {
      const values = track.values.subarray(width * i, width * (i + 1))
      assert(values.every(Number.isFinite))
      if (width === 4) assert(Math.abs(Math.hypot(...values) - 1) < 1e-6)
      else assert.equal(values[2], 0)
    }
  }
  start(clip)
  sample(0)
  const origin = [sole(0), sole(1)]
  let low = Infinity,
    high = -Infinity,
    stationary = 0,
    maxFlat = 0
  for (let k = 0; k <= 1920; k++) {
    const t = k / 960
    sample(clip.duration * t)
    for (let i = 0; i < 2; i++) {
      const p = sole(i)
      low = Math.min(low, p.minY)
      high = Math.max(high, p.minY)
      if (clip === idle) stationary = Math.max(stationary, horizontal(origin[i], p))
      if (clip === idle || (t + 0.5 * i) % 1 <= (clip === run ? runTiming : walkTiming).stance)
        maxFlat = Math.max(maxFlat, Math.abs(p.minY), Math.abs(p.maxY))
    }
  }
  assert(low > -0.0005 && maxFlat < 0.0005 && stationary < 0.0005)
  clipChecks.push({
    clip: clip.name,
    seconds: round(clip.duration),
    lowestMm: round(low * 1000),
    highestSoleMm: round(high * 1000),
    flatErrorMm: round(maxFlat * 1000),
    idleDriftMm: clip === idle ? round(stationary * 1000) : null,
  })
}
let runReport
if (withRun) {
  start(run)
  runReport = checkRun({ clip: run, sample, body, soles, target: WALK_SPEED })
  console.table(runReport.results.map(({ schedules, ...r }) => r))
}
start(walk)
function travel(i) {
  sample((i * duration) / 2)
  const a = sole(i)
  sample((i * duration) / 2 + stance)
  return a.z - sole(i).z
}
const backward = [travel(0), travel(1)]
assert(Math.abs(backward[0] - backward[1]) < 1e-6)
const natural = (backward[0] + backward[1]) / (2 * stance)
const multiplier = WALK_SPEED / natural
const cases = []
function measure(rate, speed, Hz) {
  const time = stance / rate
  const results = sides.map((side, i) => {
    const pts = []
    const count = Hz === 0 ? 540 : Math.ceil(Hz * time)
    for (let k = 0; k <= count; k++) {
      // Include both contact boundaries even when they fall between frames.
      const t = Hz === 0 ? (time * k) / count : Math.min(time, k / Hz)
      sample((i * duration) / 2 + t * rate)
      const p = sole(i)
      pts.push({ x: p.x, z: p.z + speed * t })
    }
    const drift = pts.at(-1).z - pts[0].z
    const peak = Math.max(...pts.map((p) => horizontal(pts[0], p)))
    assert(Math.abs(drift - (speed * time - backward[i])) < 1e-6)
    return { side, driftM: round(drift), peakM: round(peak) }
  })
  cases.push({
    rate: round(rate),
    speed: round(speed),
    Hz,
    stanceS: round(time),
    stepsPerSecond: round((2 * rate) / duration),
    results,
  })
}
for (const hz of [0, 30, 60, 120]) {
  measure(1, natural, hz)
  for (const rate of [1, 1.5, 2, multiplier]) measure(rate, WALK_SPEED, hz)
}
assert(cases[0].results.every((p) => p.peakM < 0.0005))
assert(cases[4].results.every((p) => p.peakM < 0.0005))

// Replay controller transforms from the unmodified playground. Each run starts
// at spawn, away from the prop boxes and wall on the positive Z side.
await RAPIER.init()
function trace(lane, yaw) {
  const { world } = createPhysics()
  try {
    const player = new PlayerController(world)
    world.step()
    function tick(forward) {
      player.move({ forward, right: 0, sprint: false, jump: false }, yaw, { x: 0, y: 0, z: 0 })
      world.step()
      player.capturePosition()
      return { ...player.position, speed: player.speed, heading: player.heading, grounded: player.grounded }
    }
    for (let i = 0; i < 60; i++) tick(0)
    for (let i = 0; i < 60; i++) tick(1)
    const ticks = Array.from({ length: 181 }, () => tick(1))
    const interpolate = (t) => {
      const f = t / STEP_SECONDS,
        k = Math.floor(f),
        a = ticks[k],
        b = ticks[k + 1]
      const lerp = (key) => a[key] + (b[key] - a[key]) * (f - k)
      return { x: lerp('x'), z: lerp('z'), angle: lerp('heading') }
    }
    const contacts = []
    for (let step = 0; step < 6; step++) {
      const i = step % 2
      const points = []
      for (let k = 0; k <= 54; k++) {
        const t = (step * duration) / 2 + (stance * k) / 54
        const { x, z, angle } = interpolate(t)
        sample(t)
        const p = sole(i)
        points.push({
          x: x + p.x * Math.cos(angle) + p.z * Math.sin(angle),
          z: z + p.z * Math.cos(angle) - p.x * Math.sin(angle),
        })
      }
      contacts.push({ foot: sides[i], driftM: round(horizontal(points[0], points.at(-1))) })
    }
    let runReplay
    if (withRun) {
      start(run)
      runReplay = replayRun({ ticks, dt: STEP_SECONDS, sample, soles, body })
      console.log(
        lane,
        'Run peak mm (elapsed, distance matched)',
        runReplay.elapsed.peakMm,
        runReplay.distanceMatched.peakMm,
        'Worst across 16 offsets',
        runReplay.elapsed.worstOf16Mm,
        runReplay.distanceMatched.worstOf16Mm,
      )
      if (!runReplay.distanceMatched.allVerticesWithinHalfMm)
        console.warn(lane, 'Distance-matched replay exceeded 0.5 mm at the sole perimeter.')
      start(walk)
    }
    const steps = ticks.slice(1)
    return {
      lane,
      seconds: round(steps.length * STEP_SECONDS),
      meanSpeed: round(horizontal(ticks[0], ticks.at(-1)) / (steps.length * STEP_SECONDS)),
      belowHalfSpeedTicks: steps.filter((p) => p.speed < WALK_SPEED / 2).length,
      airborneTicks: steps.filter((p) => !p.grounded).length,
      contacts,
      runReplay,
    }
  } finally {
    world.free()
  }
}
const traces = [trace('+X', Math.PI / 2), trace('-Z', Math.PI), trace('-X', -Math.PI / 2)]

// Illustrative ordinary crossfades only. No game-side transition rules exist
// for this GLB yet. Measure sole clearance in the mount frame.
// Sweep the Walk phase at the beginning of a transition. Compare eight
// Idle offsets and sample both directions. Timing is a viewer experiment.
const fades = []
function fade(outgoing, span, walkPhase) {
  const incoming = outgoing === idle ? walk : idle
  let min = Infinity,
    max = -Infinity
  mixer.stopAllAction()
  const a = mixer.clipAction(outgoing).reset().play()
  const b = mixer.clipAction(incoming).reset().play()
  for (let startFrame = 0; startFrame < 8; startFrame++) {
    const idlePhase = startFrame / 8
    for (let k = 0; k <= 60; k++) {
      const blend = k / 60
      const walkTime = (walk.duration * walkPhase + span * blend) % walk.duration
      const idleTime = (idle.duration * idlePhase + span * blend) % idle.duration
      a.time = outgoing === idle ? idleTime : walkTime
      b.time = incoming === idle ? idleTime : walkTime
      a.setEffectiveWeight(1 - blend)
      b.setEffectiveWeight(blend)
      mixer.update(0)
      scene.updateMatrixWorld(true)
      const floor = Math.min(sole(0).minY, sole(1).minY)
      min = Math.min(min, floor)
      max = Math.max(max, floor)
    }
  }
  return { walkStart: round(walkPhase), lowestMm: round(min * 1000), highestLowerSoleMm: round(max * 1000) }
}
for (const outgoing of [idle, walk]) {
  for (const span of [0.1, 0.2, 0.3]) {
    const choices = Array.from({ length: 32 }, (_, i) => fade(outgoing, span, i / 32))
    const error = (x) => Math.max(-x.lowestMm, x.highestLowerSoleMm)
    const best = choices.reduce((a, b) => (error(a) < error(b) ? a : b))
    fades.push({
      from: outgoing.name,
      to: outgoing === idle ? 'Walk' : 'Idle',
      seconds: span,
      zero: choices[0],
      best,
      worst: choices.reduce((a, b) => (error(a) > error(b) ? a : b)),
    })
  }
}
const slip = cases[1].results[0].driftM
const report = {
  asset,
  run: runReport,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  walkSpeed: WALK_SPEED,
  soleVertexCount: soles.map((s) => s.length),
  supportS: round(stance),
  shoeTravelM: backward.map(round),
  matchingSpeed: round(natural),
  matchedRate: round(multiplier),
  slideAt1xM: slip,
  clipChecks,
  cases,
  traces,
  fades,
}
console.table(clipChecks)
console.table(
  cases.slice(0, 5).map((c) => ({
    speed: c.speed,
    rate: c.rate,
    stepsPerSecond: c.stepsPerSecond,
    drift: c.results[0].driftM,
  })),
)
console.table(
  fades.map((f) => ({
    from: f.from,
    duration: f.seconds,
    bestPhase: f.best.walkStart,
    bestMm: f.best.lowestMm,
    worstMm: f.worst.lowestMm,
  })),
)
if (process.argv.includes('--report'))
  await writeFile(
    handoff
      ? new URL('../handoff/gait.json', review)
      : new URL(withRun ? 'validation-run.json' : 'validation.json', review),
    JSON.stringify(report, null, 2) + '\n',
  )
console.log('Walk slip at controller target (m per stance):', slip)
if (process.argv.includes('--require-match') && !withRun && Math.abs(slip) > 0.0005) process.exitCode = 1
