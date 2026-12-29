import { RoundShow, record } from '../rendering/RoundShow.ts'
import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { PlaceholderRig } from '../animation/PlaceholderRig.ts'
import { Duel } from '../combat/Duel.ts'
import { DuelView } from '../rendering/DuelView.ts'
import { OrbitCamera } from '../camera/OrbitCamera.ts'
import { PlayerController } from '../characters/PlayerController.ts'
import type { ManualFacing } from '../characters/PlayerController.ts'
import { wallClimbIntent } from '../characters/SurfaceHang.ts'
import { LEFT_GRAB, PlaygroundInput, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import { PropCarry } from '../interactions/PropCarry.ts'
import { StickyHands } from '../interactions/StickyHands.ts'
import type { HandGrabState } from '../interactions/StickyHands.ts'
import { createPhysics, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import { PlaygroundView } from '../rendering/PlaygroundView.ts'
import { HybridRagdollView } from '../rendering/HybridRagdollView.ts'
import { PlaygroundHud } from '../ui/PlaygroundHud.ts'
import { InteractionCue } from '../ui/InteractionCue.ts'
import { ArenaWind } from '../physics/ArenaWind.ts'
import { Windstorm, windConfig } from '../physics/Windstorm.ts'
import { WindstormView } from '../rendering/WindstormView.ts'

import { Club } from '../ui/Club.ts'
import { RoomView } from '../network/RoomView.ts'

const MAX_STEPS_PER_FRAME = 6

function heldProp(hand: Readonly<HandGrabState>) {
  return hand.phase === 'attached' && hand.target && 'prop' in hand.target ? hand.target.prop : null
}

// Sample unlocked targets relative to the player on physics ticks. The render
// step interpolates both endpoints in the same space as the animated root.
class AimSample {
  private previous = new Vector3()
  private current = new Vector3()
  private visible = false

  capture(point: Vector3Like | null, feet: Vector3Like) {
    if (point) {
      this.previous.copy(this.current)
      this.current.copy(point).sub(feet)
      if (!this.visible) this.previous.copy(this.current)
    }
    this.visible = !!point
  }

  render(out: Vector3, root: Vector3, alpha: number) {
    return this.visible ? out.lerpVectors(this.previous, this.current, alpha).add(root) : null
  }
}

export async function startPlayground(container: HTMLElement, signal: AbortSignal) {
  const options = new URLSearchParams(import.meta.env.DEV ? location.search : '')
  const development = import.meta.env.DEV && ['scene', 'hybrid', 'character', 'debug'].some(key => options.has(key))
  const arena = !development || options.get('scene') === 'bulalo'
  const humanoid = arena ? options.get('character') !== 'placeholder' : options.get('character') === 'base'
  const enableHybrid = arena ? options.get('hybrid') !== '0' : import.meta.env.DEV && options.get('hybrid') === '1'
  const testMode = enableHybrid && development
  const hud = new PlaygroundHud(container, testMode, arena, development ? undefined : signal)
  const menu = hud.menu

  try {
    await RAPIER.init()
    if (signal.aborted) return

    const models = arena || humanoid ? await (await import('./loadModels.ts')).loadModels(arena, humanoid, !!menu) : undefined
    const level = models?.level
    if (signal.aborted) {
      level?.world.free()
      models?.rig?.dispose()
      return
    }
    const { world, props, surfaces } = level ?? createPhysics()
    const rival = level && models?.rig && menu && level.spawns[1] ? await models.opponent() : null
    if (signal.aborted) {
      rival?.dispose()
      models?.rig?.dispose()
      world.free()
      return
    }
    // Keep the first exchange in the clear central aisle. The authored
    // practice spawns face along the counter, under its projecting sign.
    const player = new PlayerController(world, enableHybrid,
      rival ? { x: -1.5, y: .05, z: 0, heading: Math.PI / 2 } : level?.spawns[0])
    const duel = rival && level ? new Duel(level, player, { x: 1.5, y: .05, z: 0, heading: -Math.PI / 2 }, rival.arms) : null
    world.step() // Populate Rapier's query structures before the first controller or camera query.

    let view: PlaygroundView
    try {
      view = new PlaygroundView(container, props, level)
    } catch (error) {
      world.free()
      throw error
    }

    const events = windConfig(options)
    if (duel && !options.has('windInterval')) {
      events.scheduled = true
      events.warning = 4
      events.duration = [4, 4]
      if (!options.has('windStrength')) events.strength = .58
    }
    const wind = level ? new ArenaWind(new Windstorm(events), world, props) : null
    const match = duel && rival ? new DuelView(duel, rival, view.scene, container) : null
    const show = match && models?.stage && models.guest ? new RoundShow(container, view, match.effects, models.stage, models.guest) : undefined
    const windView = wind ? new WindstormView(view.scene, container) : null
    let model = models?.rig
    let rig = model ?? new PlaceholderRig()
    view.scene.add(rig.root)
    const hybrid = player.hybrid
    const physicalView = hybrid ? new HybridRagdollView(hybrid) : null
    if (physicalView) view.scene.add(physicalView.root)
    const camera = new OrbitCamera()
    camera.duel = !!duel
    camera.reset(player.heading)
    const settings = menu?.settings
    const grabs = new StickyHands(world, props, surfaces, model?.arms)
    const carry = new PropCarry(world, props, model?.arms)
    const cue = level ? new InteractionCue(container) : null
    const limitTravel = (movement: RAPIER.Vector) => {
      grabs.limitTravel(movement)
      carry.limitTravel(player.position, movement)
    }
    const aim = new Vector3()
    const leftHandPoint = new Vector3()
    const rightHandPoint = new Vector3()
    const leftAim = new AimSample()
    const rightAim = new AimSample()
    const cameraFeet = new Vector3()
    const headPosition = new Vector3()
    const testImpact = new Vector3()
    const noReaction = new Vector3()
    let testKnockdown = false
    const manualFacing: ManualFacing = { active: false, pairedMass: 0, carrying: false }
    let club: Club | undefined
    const input = new PlaygroundInput(view.renderer.domElement, hud.captureButton,
      (x, y) => {
        if (show?.opening || show?.ending) return
        const rate = settings?.sensitivity ?? 1
        camera.lookPointer(x * rate, y * rate * (settings?.invertY ? -1 : 1))
      }, active => {
        if (club?.online) { club.captureChanged(active); camera.settleLook(); return }
        if (!active) {
          camera.settleLook()
          cue?.hide()
        }
        const beginning = active && (menu?.title || duel?.result)
        if (active && duel?.result) {
          resetRound()
          menu?.result('', '')
        }
        if (beginning && match) {
          match.effects.enableSound()
          show?.begin()
        } else if (show?.opening) {
          show.pause(active)
        }
        if (!active && !duel?.result && !show?.opening) match?.effects.reset()
        hud.setCaptured(active)
        windView?.capture(active)
      }, () => hud.captureError(),
      testMode ? () => { testKnockdown = true } : undefined)
    window.addEventListener('keydown', event => {
      if (event.code !== 'Space' || event.repeat || !show?.opening || !document.pointerLockElement) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (club?.online) show.skip(() => club?.vote())
      else {
        show.skip()
        input.discard()
        model?.resetPose()
        match?.rival.resetPose()
        lastFrame = undefined
      }
    }, { capture: true, signal })
    if (settings) input.fightKeys = settings.keys
    if (match && menu) menu.bindSound(match.effects.sound)
    if (match) hud.captureButton.addEventListener('click', () => match.effects.enableSound(), { signal })
    hud.ready(world.colliders.len(), model ? 'Base humanoid' : humanoid ? 'Placeholder fallback' : 'Placeholder')

    let animationFrame = 0
    let paused = false
    let titleShot = false
    let lastFrame: number | undefined
    let accumulator = 0
    let carryHeading = 0
    let carryPoseWeight = 0
    let controls = input.read(false, false, 0)
    let climbIntent = 0

    // Menu snapshots use the same renderer, lights and assets as gameplay.
    const initial = menu ? props.map(({ body }) => ({ body, at: body.translation(), rotation: body.rotation() })) : []
    function resetRound() {
      show?.clear()
      grabs.reset()
      carry.cancel()
      input.cancelCarryPress()
      input.setSupport(0)
      if (duel) duel.reset()
      else player.reset()
      match?.reset()
      wind?.reset()
      level?.motion.reset()
      windView?.reset()
      model?.resetPose()
      camera.reset(player.heading)
      carryPoseWeight = 0
      for (const { body, at, rotation } of initial) {
        if (!body.isValid()) continue
        body.setTranslation(at, true)
        body.setRotation(rotation, true)
        body.setLinvel(noReaction, true)
        body.setAngvel(noReaction, true)
      }
      view.captureProps()
      view.captureProps()
      accumulator = 0
      lastFrame = undefined
      paused = false
    }
    menu?.bind(resetRound)
    let preview: typeof model
    if (menu && duel && match && model && show) {
      const room = new RoomView(container, duel, view, match.effects, camera, show)
      club = new Club(menu, room, match.effects, input, model, next => {
        rig.root.removeFromParent()
        if (model && next.root.name === match.rival.root.name) {
          match.rival.root.removeFromParent()
          match.rival.dispose()
          match.rival = model
          model.root.visible = false
          view.scene.add(model.root)
        } else if (model !== next) model?.dispose()
        model = rig = next
        view.scene.add(next.root)
      }, () => {
        for (const prop of props) prop.body.setEnabled(true)
        resetRound()
        match.rootCanvas()
        menu.redraw()
      }, signal)
    }

    function frame(now: number) {
      if (menu && settings) {
        if (match) match.effects.voices = settings.voices
        duel?.setDifficulty(settings.difficulty)
        view.setQuality(settings.quality)
        if (preview && (!club?.picking || preview !== club.preview)) {
          if (preview !== rig) { preview.root.removeFromParent(); preview.dispose() }
          preview = undefined
        }
        if (club?.online) {
          rig.root.visible = false
          match?.hide()
          club.frame(now)
          lastFrame = now
          animationFrame = requestAnimationFrame(frame)
          return
        }
        if (club?.picking) {
          preview = club.preview
          rig.root.visible = false
          if (!preview.root.parent) view.scene.add(preview.root)
          preview.root.visible = true
          preview.root.position.set(0,0,0)
          preview.root.rotation.y = club.rotation
          preview.preview(Math.min(.075, (now - (lastFrame ?? now)) / 1000))
          const w = container.clientWidth, h = container.clientHeight
          view.camera.position.set(0,1.07, Math.max(club.distance, 2.42 * h / w))
          view.camera.fov = 49
          view.camera.setViewOffset(w,h,-.215*w,0,w,h)
          view.camera.lookAt(0,.96,0)
          view.renderer.render(view.scene,view.camera)
          lastFrame = now
          animationFrame = requestAnimationFrame(frame)
          return
        }
        if (menu.title) {
          match?.hide()
          if (menu.needsRender()) {
            titleShot = true
            model?.resetPose()
            view.prepareProps(1, grabs.left, grabs.right, null)
            if (physicalView) physicalView.root.visible = false
            rig.root.visible = true
            rig.root.position.set(0, 0, 0)
            rig.root.rotation.y = -0.55
            for (let i = 0; i < 9; ++i) {
              rig.animate(0.06, 0, true, false, 0, 0)
              rig.poseHands(0.06, leftHandPoint.set(0.13, 1.16, 0.43), rightHandPoint.set(-0.58, 1.04, 0.17))
            }
            const width = container.clientWidth
            const height = container.clientHeight
            const aspect = width / height
            view.camera.position.set(-0.3, 0.78, Math.max(2.45, 3.35 / aspect))
            view.camera.fov = 49
            view.camera.setViewOffset(width, height, -0.265 * width, 0, width, height)
            view.camera.lookAt(0, 0.935, 0)
            view.titleLight.visible = true
            view.renderer.render(view.scene, view.camera)
          }
          lastFrame = now
          animationFrame = requestAnimationFrame(frame)
          return
        }
        if (titleShot) {
          titleShot = false
          model?.resetPose()
          view.titleLight.visible = false
          view.camera.clearViewOffset()
          view.camera.fov = 68
          view.camera.updateProjectionMatrix()
        }
        if (show && model && match && duel) {
          const dt = Math.max(0, Math.min(.075, (now - (lastFrame ?? now)) / 1000))
          if (duel.result) {
            match.hide()
            show.victory([model,match.rival], duel.result === 'Draw' ? -1 : duel.you.out ? 1 : 0, now, dt)
            lastFrame = now
            animationFrame = requestAnimationFrame(frame)
            return
          }
          if (!menu.paused && show.opening) {
            lastFrame = now
            if (show.intro([model, match.rival], now, dt)) {
              animationFrame = requestAnimationFrame(frame)
              return
            }
            input.discard()
            model.resetPose()
            match.rival.resetPose()
          }
        }
        if (duel && menu.paused) {
          if (!paused) {
            grabs.reset()
            duel.you.grip = duel.you.lift = duel.you.releaseWindow = 0
            duel.you.cancelPunch()
            duel.cancelPickup()
            input.cancelCarryPress()
            input.setSupport(0)
            windView?.reset()
            match?.hide()
          }
          paused = true
          lastFrame = now
          animationFrame = requestAnimationFrame(frame)
          return
        }
        // Advance one cleanup step on capture loss, then freeze until Resume.
        if (paused && menu.paused) {
          lastFrame = now
          if (menu.needsRender()) view.renderer.render(view.scene, view.camera)
          animationFrame = requestAnimationFrame(frame)
          return
        }
        paused = menu.paused
      }
      const dt = Math.min((now - (lastFrame ?? now)) / 1000, STEP_SECONDS * MAX_STEPS_PER_FRAME)
      lastFrame = now
      camera.advanceLook(dt)
      accumulator = paused ? STEP_SECONDS : accumulator + dt
      while (accumulator >= STEP_SECONDS) {
        const grabInput = input.readGrabs(carry.reservedHands)
        const carryInput = input.readCarry()
        camera.aimDirection(aim, true)
        const steeringYaw = camera.controlYaw
        if (duel) {
          duel.prepare(input.readFight(), grabInput, carryInput, aim, carry, grabs)
          if (duel.you.stun || duel.you.attack || duel.you.dodge || duel.you.stumble) input.cancelCarryPress(true)
          if (player.hybrid?.mode === 'Knockdown' && (grabs.occupiedHands || carry.reservedHands)) {
            duel.slipper.disarm(carry, duel.tick)
            grabs.reset(grabInput.held, 'Knockdown', 'Player')
            input.cancelCarryPress()
          }
        }
        climbIntent = 0
        const impact = testKnockdown ? testImpact.set(aim.x, 0, aim.z).normalize().multiplyScalar(2.6).setY(0.7)
          : player.propImpact()
        testKnockdown = false
        if (!duel && (player.needsReset() || level?.motion.beyondRecovery(player.position, player.supportHands))) {
          grabs.reset(grabInput.held)
          carry.cancel('Player reset', 'Player')
          input.cancelCarryPress()
          controls = input.read(false, true, 0)
          player.reset()
          if (!paused) wind?.step(player.position.y, 0, grabs.left, grabs.right, null)
          model?.resetPose()
          camera.reset(player.heading)
        } else {
          if (impact && player.knockDown(impact)) {
            grabs.reset(grabInput.held, 'Knockdown', 'Player')
            if (duel) duel.slipper.disarm(carry, duel.tick)
            else carry.cancel('Knockdown', 'Player')
            input.cancelCarryPress()
          }
          const acceptsGrips = player.acceptsGrips
          // An existing anchor owns this tick, including the release tick. Discard
          // any F press begun during a hang instead of replaying it on landing.
          const wasAnchored = !!hybrid?.mode || player.hang.count > 0
          if (!wasAnchored) {
            carry.step(carryInput, grabInput.active, grabInput.held | grabs.occupiedHands | (duel?.you.grip ?? 0), player, aim, grabInput.interruption)
          }
          const reaction = grabs.step(grabInput, player, aim, carry.reservedHands | (duel?.you.grip ?? 0), carry.state.prop, acceptsGrips)
          const left = acceptsGrips ? grabs.leftAnchor : null
          const right = acceptsGrips ? grabs.rightAnchor : null
          const validHands = (left ? LEFT_GRAB : 0) | (right ? RIGHT_GRAB : 0)
          const anchored = wasAnchored || validHands !== 0
          if (anchored) input.cancelCarryPress()
          controls = input.read(player.grounded, anchored, validHands)
          const lockedHands = player.supportHands & validHands
          climbIntent = controls.shift ? controls.reelIntent
            : wallClimbIntent(controls, steeringYaw, aim.y, lockedHands, left, right)
          manualFacing.active = acceptsGrips && (grabInput.held & ~carry.reservedHands) !== 0
          manualFacing.pairedMass = grabs.pairedLoadMass
          manualFacing.bearing = grabs.loadBearing(player)
          if (duel && !player.hang.ledgePhase && !player.hybrid?.mode
            && (duel.you.attack || duel.you.guard || duel.you.grip || duel.you.dodge || duel.you.stumble)) {
            manualFacing.active = true
            manualFacing.bearing = duel.you.stumble ? duel.you.stumbleYaw : duel.you.attack?.yaw ?? steeringYaw
          }
          manualFacing.carrying = Boolean(carry.reservedHands)
          const gust = paused ? noReaction
            : wind?.step(player.position.y, player.supportHands & validHands, grabs.left, grabs.right,
              carry.state.prop, duel?.tick, duel?.positions)
          duel?.move(controls, carry, grabs, wind?.storm)
          if (gust && duel?.you.guard) gust.multiplyScalar(.44)
          player.sampleImpacts(props, duel?.controlled)
          const force = level && gust && !paused ? level.motion.waterForce(player.position, lockedHands, gust) : gust
          player.move(controls, steeringYaw, reaction, left, right, climbIntent, limitTravel, manualFacing,
            [grabs.reachingPoint(LEFT_GRAB), grabs.reachingPoint(RIGHT_GRAB)], force)
          carry.followStep(player.body)
          if (hybrid) grabs.rejectSurfaceGrips(hybrid.readRejectedGrips())
          if (acceptsGrips && hybrid?.mode === 'Falling') grabs.reset(grabInput.held, 'Hands released from hang', 'Player')
        }
        leftAim.capture(grabs.left.phase === 'reaching' ? grabs.reachingPoint(LEFT_GRAB) : null, player.position)
        rightAim.capture(grabs.right.phase === 'reaching' ? grabs.reachingPoint(RIGHT_GRAB) : null, player.position)
        if (!paused) level?.motion.step(player.position)
        world.step()
        player.capturePosition()
        input.setSupport(player.supportHands)
        view.captureProps()
        accumulator -= STEP_SECONDS
        if (duel) {
          duel.finish()
          if (duel.result) {
            accumulator = 0
            break
          }
        }
      }

      const alpha = accumulator / STEP_SECONDS
      if (!paused) level?.motion.render(alpha)
      const previous = player.previousPosition
      const current = player.position
      rig.root.position.set(MathUtils.lerp(previous.x, current.x, alpha),
        MathUtils.lerp(previous.y, current.y, alpha), MathUtils.lerp(previous.z, current.z, alpha))
      const recovery = player.recoveryPosition
      if (model && recovery && hybrid) rig.root.position.lerp(recovery, hybrid.recoveryBlend)
      const movementHeading = MathUtils.lerp(player.previousHeading, player.heading, alpha)
      if (carry.reservedHands) carryHeading = carry.heading
      carryPoseWeight = MathUtils.damp(carryPoseWeight, carry.reservedHands ? 1 : 0, 18, dt)
      const carryAngle = carryHeading - movementHeading
      rig.root.rotation.y = movementHeading + Math.atan2(Math.sin(carryAngle), Math.cos(carryAngle)) * carryPoseWeight
      const loadMass = carry.state.prop?.body.isValid() ? carry.state.prop.body.mass() : grabs.pairedLoadMass
      rig.animate(dt, player.speed, player.grounded, player.sprinting, player.accelerationX, player.accelerationZ,
        player.support === 'Suspended' ? player.hang.velocity : null, loadMass, player.hang.pulling === 'Climbing',
        player.isPhysicalHanging ? player.hangAcceleration : null, player.hang.loadBias)
      model?.applyMotion(dt, player.resolvedAcceleration, player.speed, loadMass, player.landing,
        player.hang.mantleProgress, hybrid?.mode === 'Hanging')
      if (model && match) {
        model.weaponHands = (carry.state.prop?.weapon ? carry.reservedHands : 0)
          | (heldProp(grabs.left)?.weapon ? LEFT_GRAB : 0) | (heldProp(grabs.right)?.weapon ? RIGHT_GRAB : 0)
        match.playerPose(model, dt, grabs.occupiedHands | carry.reservedHands, carry.state.charge)
      }
      if (!hybrid?.mode && !player.hang.ledgePhase && !carry.reservedHands) {
        model?.guardSides(world, grabs.occupiedHands | (duel?.you.grip ?? 0) | (duel?.you.attack?.hand ?? 0)
          | (grabs.left.phase === 'reaching' ? LEFT_GRAB : 0) | (grabs.right.phase === 'reaching' ? RIGHT_GRAB : 0))
      }
      view.prepareProps(alpha, grabs.left, grabs.right, carry.state.prop)
      const seeking = hybrid?.mode === 'Hanging' ? grabs.occupiedHands & ~player.supportHands : 0
      // A pending wrist is still a reach. Keep its IK weight through the
      // seek and only switch to contact tracking once the joint locks.
      const left = (seeking & LEFT_GRAB) && grabs.leftAnchor && !model ? null
        : view.handPoint(carry.leftTarget ?? (grabs.left.phase === 'attached' ? grabs.left.target : null), leftHandPoint)
      const right = (seeking & RIGHT_GRAB) && grabs.rightAnchor && !model ? null
        : view.handPoint(carry.rightTarget ?? (grabs.right.phase === 'attached' ? grabs.right.target : null), rightHandPoint)
      const physicalVisible = physicalView?.update(Boolean(hybrid?.mode), alpha, player.heading, dt, recovery,
        hybrid?.recoveryBlend ?? 0, player.hang.ledgePhase ? rig.root.position : null, !!model)
      rig.poseHands(dt,
        match?.hand(LEFT_GRAB) ?? left ?? leftAim.render(leftHandPoint, rig.root.position, alpha),
        match?.hand(RIGHT_GRAB) ?? right ?? rightAim.render(rightHandPoint, rig.root.position, alpha),
        physicalVisible && physicalView ? physicalView : undefined,
        hybrid?.mode ? hybrid.recoveryBlend : physicalView?.ledgeBlend, (grabs.occupiedHands & ~seeking) | carry.reservedHands | (duel?.you.grip ?? 0),
        hybrid?.postureActive)
      if (model && physicalView) physicalView.root.visible = false
      rig.root.visible = !!model || !physicalVisible
      cameraFeet.copy(rig.root.position)
      if (!model && recovery && hybrid) cameraFeet.lerp(recovery, hybrid.recoveryBlend)
      const head = !model && physicalVisible && physicalView
        ? physicalView.pose('Head').getWorldPosition(headPosition)
        : rig.headCenter(headPosition)
      camera.follow(view.camera, world, cameraFeet, dt, head,
        carry.state.prop ?? heldProp(grabs.left), heldProp(grabs.right), !!carry.reservedHands || !!duel?.slipper.prop,
        level?.motion.canalView(cameraFeet, camera.controlYaw), duel?.cpu.actor.position)
      if (duel) duel.arena.motion.frameTraffic(view.camera.position, cameraFeet, dt)
      if (wind && windView) {
        if (paused) windView.reset()
        else windView.render(wind.storm, wind.support, view.camera, cameraFeet, dt)
      }
      if (model && match) match.render(model, alpha, dt, view.camera, input.fightKeys, paused)
      view.render(now)
      if (duel?.result && !menu?.paused && !menu?.root.classList.contains('finished')) {
        const winner = duel.result === 'Draw' ? '' : (duel.you.out ? match?.rival : model)?.root.name
        windView?.reset()
        document.exitPointerLock()
        menu?.result(duel.result, duel.you.out || duel.cpu.out, winner, record(duel.you, duel.tick))
      }
      if (duel?.result) cue?.hide()
      else if (cue) cue.update(view.camera, world, grabs, carry, player, camera.aimDirection(aim, true), duel)
      hud.update(now, player, grabs.left, grabs.right, carry.state, camera, rig, model?.animation,
        controls.shift, climbIntent)
      animationFrame = requestAnimationFrame(frame)
    }
    animationFrame = requestAnimationFrame(frame)

    signal.addEventListener('abort', () => {
      cancelAnimationFrame(animationFrame)
      input.dispose()
      grabs.reset(0, 'Session ended', 'Session')
      carry.cancel()
      models?.guest?.dispose()
      match?.dispose()
      model?.dispose()
      windView?.dispose()
      view.dispose()
      world.free()
      container.replaceChildren()
    }, { once: true })
  } catch (error) {
    if (signal.aborted) return
    hud.startupError()
    console.error('Physics Playground startup failed', error)
  }
}
