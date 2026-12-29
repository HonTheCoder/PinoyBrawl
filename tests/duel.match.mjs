// Optional end-to-end route for duel.browser.mjs. Run it in a fresh page.
// Keep the CPU, arena and match clock live. Pin only the order of the
// pickups so a long weapon and a throw are both available on this route.
export async function playRound() {
  const { CAMERA_GROUPS } = await import('/src/physics/playgroundPhysics.ts')
  const { duel, view, player, carry, camera, model } = window.replay
  const items = duel.drops.items
  duel.drops.order.splice(0, 4, items[1], items[3], items[0], items[2])
  const draw = view.render.bind(view)
  const now = performance.now.bind(performance)
  performance.now = () => window.clock
  view.render = time => {
    if (duel.tick % 300 === 0 || duel.result) draw(time)
    else view.camera.updateMatrixWorld()
  }

  const held = new Set()
  function key(code, down) {
    if (held.has(code) === down) return
    if (down) held.add(code)
    else held.delete(code)
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }))
  }
  function tap(code) { key(code, true); key(code, false) }
  const angle = a => Math.atan2(Math.sin(a), Math.cos(a))
  const route = [[0, 2.55], [5.1, 2.48], [6.4, 2.49], [8.6, 3.68], [8.4, 4.26],
    [7.5, 4.16], [.15, 4.1], [3.4, 4.4], [5.4, 3.45]]
  const report = { cornerFrames: 0, closeFrames: 0, overlap: 0, maxPull: 0, minGap: Infinity,
    gripFrames: 0, peakGrip: 0, weapons: [], swings: 0, throws: 0, clipped: 0, dialogue: [] }
  const sound = window.replay.match.effects.sound
  const comment = sound.comment.bind(sound)
  sound.comment = call => {
    report.dialogue.push([duel.tick, call])
    comment(call)
  }
  let waypoint = 0, arrived = 0, blocked = 0, release = 0, action = 0, acquired = 0
  let grabbed = false, previous, swing
  const target = view.camera.position.clone()
  const rotation = view.camera.quaternion.clone().identity()
  const fixed = c => c.parent()?.isFixed() ?? true
  for (let frame = 0; frame < 15000 && !duel.result; frame++) {
    const { tick, you, cpu } = duel
    const p = player.position, rival = cpu.actor.position
    const range = Math.hypot(p.x - rival.x, p.z - rival.z)
    const prop = carry.state.prop
    if (prop && prop !== previous) {
      acquired = tick
      if (prop.weapon) report.weapons.push(prop.label)
    }
    previous = prop
    const drops = items.filter(d => d.phase === 'hover' || d.phase === 'warning')
      .sort((a, b) => a.center.distanceTo(p) - b.center.distanceTo(p))
    let goal = rival, stop = carry.meleeOnly ? 1.18 : .87, sprint = false, pitch = .28
    if (release && tick >= release) {
      key('KeyF', false)
      release = 0
      action = tick
    }
    if (tick < 1090) {
      // Carry a crate past the fence, flick at the striped pole and
      // return to the plaza for the first pair of drops.
      if (waypoint < route.length) {
        const [x, z] = route[waypoint]
        goal = { x, z }
        stop = .34
        sprint = true
        if (Math.hypot(x - p.x, z - p.z) < .5 || tick - arrived > 175) {
          waypoint++
          arrived = tick
        }
      } else {
        goal = { x: 5.38, z: 3.52 }
        stop = .45
      }
      if (!prop && !grabbed && duel.pickup && tick > 36 && tick < 450) {
        tap('KeyF')
        grabbed = true
      }
      if (prop && tick - acquired >= 16 && !release && tick - action > 5) {
        key('KeyF', true)
        release = tick + 36
      }
      key('KeyC', !!cpu.attack && cpu.progress > .13 && range < 1.55 && !prop)
      if (cpu.attack && range < 1.4 && cpu.progress < .14 && !you.dodgeCooldown && !prop) tap('KeyV')
    } else if (!prop && drops.length && tick < 10200) {
      goal = drops[0].center
      stop = drops[0].phase === 'warning' ? .91 : .38
      sprint = true
      if (duel.pickup?.weapon && tick - action > 8) { tap('KeyF'); action = tick }
    } else {
      pitch = prop && !carry.meleeOnly ? .07 : .24
      sprint = range > 2
      if (prop && !carry.meleeOnly && !release && tick - acquired > 25 && tick - action > 5 && range < 4.8) {
        key('KeyF', true)
        release = tick + 49
      }
      if (!release && tick - action > 17 && range < stop + .32 && you.ready && !you.attack) {
        tap(prop || you.nextHand === 2 ? 'KeyE' : 'KeyQ')
        action = tick
      }
      if (carry.meleeOnly && tick - acquired > 225 && !you.attack && drops.length) tap('KeyF')
      key('KeyC', !!cpu.attack && !you.attack && range < 1.4 && cpu.progress > .25 && tick % 100 < 43)
    }
    key('KeyR', !!player.hybrid.mode)
    if (blocked % 42 === 19 && player.grounded) tap('Space')
    const heading = Math.atan2(goal.x - p.x, goal.z - p.z)
    const distance = Math.hypot(goal.x - p.x, goal.z - p.z)
    const flick = (waypoint === 5 || waypoint === 7) && tick - arrived < 25
    const moving = distance > stop && !flick
    const yaw = flick ? camera.controlYaw + (tick - arrived < 12 ? .36 : -.36) : heading
    document.dispatchEvent(new MouseEvent('mousemove', {
      movementX: Math.round(-angle(yaw - camera.controlYaw) * 400),
      movementY: Math.round((pitch + camera.aimPitch) * 400),
    }))
    key('KeyW', moving && Math.abs(angle(camera.controlYaw - heading)) < .86)
    key('KeyD', moving && blocked > 16 && blocked % 80 < 40)
    key('KeyA', moving && blocked > 16 && blocked % 80 >= 40)
    key('ShiftLeft', sprint && moving && distance > 1.15)
    const before = camera.boomDistance
    window.runFrame(window.clock += 1000 / 60 + .0005)
    if (duel.result) break
    if (!Number.isFinite(view.camera.position.lengthSq() + p.x + p.y + p.z)) throw Error('Invalid position at ' + tick)
    if (you.ready && !you.grip && !cpu.grip && held.has('KeyW') && player.speed < .21 && !you.attack) blocked++
    else blocked = 0
    if (!player.hybrid.mode && !cpu.actor.hybrid.mode && Math.abs(p.y - rival.y) < 1.05) {
      const gap = Math.hypot(p.x - rival.x, p.z - rival.z)
      report.minGap = Math.min(report.minGap, gap)
      if (gap < .64) report.overlap++
      if (gap < 1.1) report.closeFrames++
    }
    if (prop?.weapon && carry.state.prop === prop && tick - acquired > 15 && !player.hybrid.mode) {
      report.gripFrames++
      if (carry.leftTarget || !carry.rightTarget) throw Error('Wrong hand at ' + tick)
      const handle = duel.arena.visuals.get(prop).localToWorld(target.copy(carry.rightTarget.localPoint))
      report.peakGrip = Math.max(report.peakGrip, model.glove(2, view.camera.position.clone()).distanceTo(handle))
    }
    if (you.attack?.prop && you.attack !== swing) { swing = you.attack; report.swings++ }
    if (prop && !carry.state.prop && carry.state.releaseReason === 'Thrown with F') report.throws++
    if (Math.abs(p.x) > 8 && p.z > 3.5 && p.z < 6) report.cornerFrames++
    if (tick > 10) report.maxPull = Math.max(report.maxPull, before - camera.boomDistance)
    if (duel.arena.world.intersectionWithShape(view.camera.position, rotation, camera.probe,
      undefined, CAMERA_GROUPS, undefined, undefined, fixed)) report.clipped++
  }
  performance.now = now
  sound.comment = comment
  view.render = draw
  return { result: duel.result, reason: duel.you.out || duel.cpu.out, seconds: duel.seconds, ...report }
}
