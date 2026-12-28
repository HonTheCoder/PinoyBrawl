import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { runTiming } from '../../assets-source/characters/base_humanoid/animations/run.mjs'

const mm = (m) => Number((m * 1000).toFixed(6))
const { duration, travel, stance } = runTiming
const support = duration * stance
const step = duration / 2
const speed = travel / duration
const sides = ['left', 'right']

// Evaluate every flat-sole vertex of the imported skin. Express drift relative
// to each vertex's own touchdown mark, including intermediate frames.
export function checkRun({ clip, sample, body, soles, target }) {
  assert.equal(clip.duration, duration)
  assert.equal(speed, target)
  assert.equal(support, 0.1)
  const point = new Vector3()
  const results = soles.map((indices, i) => {
    const start = step * i
    sample(start)
    const marks = indices.map((index) => body.getVertexPosition(index, new Vector3()))
    let vertical = 0,
      end = 0
    function at(t) {
      sample(start + t)
      let peak = 0
      for (const [k, index] of indices.entries()) {
        body.getVertexPosition(index, point)
        const mark = marks[k]
        peak = Math.max(peak, Math.hypot(point.x - mark.x, point.z + speed * t - mark.z))
        vertical = Math.max(vertical, Math.abs(point.y))
      }
      return peak
    }
    const schedules = [0, 24, 30, 60, 90, 120, 144, 240].map((hz) => {
      // Eight offsets include frames that do not align with an authored key.
      const offsets = hz ? 8 : 1
      const stride = hz ? 1 / hz : support / 2000
      let peak = 0
      for (let offset = 0; offset < offsets; offset++) {
        for (let k = 0; (k + offset / offsets) * stride < support; k++)
          peak = Math.max(peak, at((k + offset / offsets) * stride))
      }
      end = at(support)
      peak = Math.max(peak, end)
      assert(peak < 0.0005, sides[i] + ' slipped ' + mm(peak) + ' mm')
      return { hz, offsets, peakMm: mm(peak) }
    })
    assert(vertical < 0.0005)
    // Check the whole recovery arc, allowing the shoe to ease out of
    // contact for the first and last 5 ms.
    let clearance = Infinity,
      apex = 0
    for (let k = 1; k < 1600; k++) {
      const t = support + ((duration - support) * k) / 1600
      sample(start + t)
      let low = Infinity
      for (const index of indices) low = Math.min(low, body.getVertexPosition(index, point).y)
      if (k >= 20 && k <= 1580) clearance = Math.min(clearance, low)
      apex = Math.max(apex, low)
    }
    assert(clearance > 0, 'Secondary ground contact ' + mm(clearance))
    return {
      side: sides[i],
      verticalMm: mm(vertical),
      endMm: mm(end),
      peakMm: Math.max(...schedules.map((s) => s.peakMm)),
      minSwingMm: mm(clearance),
      apexMm: mm(apex),
      schedules,
    }
  })
  return { duration, speed, travel, support, stepsPerSecond: 1 / step, results }
}

// Replay the same straight-line positions twice. One clock follows elapsed
// time. The comparison clock follows measured ground distance. This test
// never feeds back into the controller or writes to the game.
export function replayRun({ ticks, dt, sample, soles, body }) {
  const distance = [0]
  for (let k = 1; k < ticks.length; k++) {
    const a = ticks[k - 1],
      b = ticks[k]
    distance.push(distance[k - 1] + Math.hypot(b.x - a.x, b.z - a.z))
  }
  function sweep(byDistance, offset) {
    const points = []
    // Include physics tick boundaries and exact plant endpoints. Resolve
    // both time bases on the same linearly interpolated trajectory.
    const clock = byDistance ? distance.map((d) => d / speed) : ticks.map((_, k) => k * dt)
    const last = clock.at(-1)
    let tick = 0
    // Start on the first complete contact, which can be the right shoe.
    for (let n = offset >= step ? -1 : 0; n * step + offset + support <= last + 1e-9; n++) {
      const begin = n * step + offset
      const i = (n + 2) % 2
      const times = Array.from({ length: 101 }, (_, k) => begin + (support * k) / 100)
      for (const t of clock) if (t > begin && t < begin + support) times.push(t)
      times.sort((a, b) => a - b)
      let peak = 0,
        centerPeak = 0
      const marks = soles[i].map(() => new Vector3())
      const point = new Vector3()
      for (const t of times) {
        while (tick + 2 < clock.length && clock[tick + 1] <= t) tick++
        const f = (t - clock[tick]) / (clock[tick + 1] - clock[tick] || 1)
        const lerp = (key) => ticks[tick][key] * (1 - f) + ticks[tick + 1][key] * f
        const yaw = lerp('heading')
        sample(t - offset + duration)
        const sin = Math.sin(yaw),
          cos = Math.cos(yaw)
        const x = lerp('x'),
          z = lerp('z')
        let dx = 0,
          dz = 0
        for (const [k, index] of soles[i].entries()) {
          body.getVertexPosition(index, point)
          const px = x + point.x * cos + point.z * sin
          const pz = z + point.z * cos - point.x * sin
          if (t === begin) marks[k].set(px, 0, pz)
          const vx = px - marks[k].x,
            vz = pz - marks[k].z
          dx += vx
          dz += vz
          peak = Math.max(peak, Math.hypot(vx, vz))
        }
        centerPeak = Math.max(centerPeak, Math.hypot(dx, dz) / marks.length)
      }
      points.push({ foot: sides[i], peakMm: mm(peak), centerMm: mm(centerPeak) })
    }
    return points
  }
  function summary(byDistance) {
    const contacts = sweep(byDistance, 0)
    const peak = (pts) => Math.max(...pts.map((c) => c.peakMm))
    const sets = Array.from({ length: 16 }, (_, i) =>
      i === 0 ? contacts : sweep(byDistance, (i * duration) / 16),
    )
    const offsets = sets.map(peak)
    const centers = sets.flat().map((c) => c.centerMm)
    assert(contacts.length >= 10)
    return {
      contacts,
      peakMm: peak(contacts),
      worstOf16Mm: Math.max(...offsets),
      worstCenterMm: Math.max(...centers),
    }
  }
  const elapsed = summary(false),
    distanceMatched = summary(true)
  assert(distanceMatched.worstCenterMm < 0.5)
  assert(distanceMatched.worstOf16Mm < elapsed.worstOf16Mm)
  distanceMatched.allVerticesWithinHalfMm = distanceMatched.worstOf16Mm < 0.5
  return { elapsed, distanceMatched }
}
