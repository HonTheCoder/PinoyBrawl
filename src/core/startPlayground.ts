import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import type { Vector3Like } from 'three'
import { PlaceholderRig } from '../animation/PlaceholderRig.ts'
import { OrbitCamera } from '../camera/OrbitCamera.ts'
import { PlayerController } from '../characters/PlayerController.ts'
import type { ManualFacing } from '../characters/PlayerController.ts'
import { wallClimbIntent } from '../characters/SurfaceHang.ts'
import { LEFT_GRAB, PlaygroundInput, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import { PropCarry } from '../interactions/PropCarry.ts'
import { StickyHands } from '../interactions/StickyHands.ts'
import { createPhysics, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import { PlaygroundView } from '../rendering/PlaygroundView.ts'
import { HybridRagdollView } from '../rendering/HybridRagdollView.ts'
import { PlaygroundHud } from '../ui/PlaygroundHud.ts'
import { ArenaWind } from '../physics/ArenaWind.ts'
import { Windstorm, windConfig } from '../physics/Windstorm.ts'
import { WindstormView } from '../rendering/WindstormView.ts'

const MAX_STEPS_PER_FRAME = 6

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

    const models = arena || humanoid ? await (await import('./loadModels.ts')).loadModels(arena, humanoid) : undefined
    const level = models?.level
    if (signal.aborted) {
      level?.world.free()
      models?.rig?.dispose()
      return
    }
    const { world, props, surfaces } = level ?? createPhysics()
    const player = new PlayerController(world, enableHybrid, level?.spawns[0])
    world.step() // Populate Rapier's query structures before the first controller or camera query.

    let view: PlaygroundView
    try {
      view = new PlaygroundView(container, props, level)
    } catch (error) {
      world.free()
      throw error
    }

    const wind = level ? new ArenaWind(new Windstorm(windConfig(options)), world, props) : null
    const windView = wind ? new WindstormView(view.scene, container) : null
    const model = models?.rig
    const rig = model ?? new PlaceholderRig()
    view.scene.add(rig.root)
    const hybrid = player.hybrid
    const physicalView = hybrid ? new HybridRagdollView(hybrid) : null
    if (physicalView) view.scene.add(physicalView.root)
    const camera = new OrbitCamera()
    camera.reset(player.heading)
    const settings = menu?.settings
    const grabs = new StickyHands(world, props, surfaces, model?.arms)
    const carry = new PropCarry(world, props, model?.arms)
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
    const cameraHead = model?.root.getObjectByName('draft_head')
    const testImpact = new Vector3()
    const noReaction = new Vector3()
    let testKnockdown = false
    const manualFacing: ManualFacing = { active: false, pairedMass: 0, carrying: false }
    const input = new PlaygroundInput(view.renderer.domElement, hud.captureButton,
      (x, y) => {
        const rate = settings?.sensitivity ?? 1
        camera.lookPointer(x * rate, y * rate * (settings?.invertY ? -1 : 1))
      }, active => {
        if (!active) camera.settleLook()
        hud.setCaptured(active)
        windView?.capture(active)
      }, () => hud.captureError(),
      testMode ? () => { testKnockdown = true } : undefined)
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
    menu?.bind(() => {
      grabs.reset()
      carry.cancel()
      input.cancelCarryPress()
      input.setSupport(0)
      player.reset()
      wind?.reset()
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
    })

    function frame(now: number) {
      if (menu && settings) {
        view.setQuality(settings.quality)
        if (menu.title) {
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
      accumulator = paused ? STEP_SECONDS : accumulator + dt
      while (accumulator >= STEP_SECONDS) {
        const grabInput = input.readGrabs(carry.reservedHands)
        const carryInput = input.readCarry()
        camera.aimDirection(aim, true)
        const steeringYaw = camera.controlYaw
        climbIntent = 0
        const impact = testKnockdown ? testImpact.set(aim.x, 0, aim.z).normalize().multiplyScalar(2.6).setY(0.7)
          : player.propImpact()
        testKnockdown = false
        if (player.needsReset()) {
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
            carry.cancel('Knockdown', 'Player')
            input.cancelCarryPress()
          }
          const acceptsGrips = player.acceptsGrips
          // An existing anchor owns this tick, including the release tick. Discard
          // any F press begun during a hang instead of replaying it on landing.
          const wasAnchored = !!hybrid?.mode || player.hang.count > 0
          if (!wasAnchored) {
            carry.step(carryInput, grabInput.active, grabInput.held | grabs.occupiedHands, player, aim, grabInput.interruption)
          }
          const reaction = acceptsGrips ? grabs.step(grabInput, player, aim, carry.reservedHands, carry.state.prop) : noReaction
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
          manualFacing.carrying = Boolean(carry.reservedHands)
          const gust = paused ? noReaction
            : wind?.step(player.position.y, player.supportHands & validHands, grabs.left, grabs.right, carry.state.prop)
          player.move(controls, steeringYaw, reaction, left, right, climbIntent, limitTravel, manualFacing,
            [grabs.reachingPoint(LEFT_GRAB), grabs.reachingPoint(RIGHT_GRAB)], gust)
          if (hybrid) grabs.rejectSurfaceGrips(hybrid.readRejectedGrips())
          if (acceptsGrips && hybrid?.mode === 'Falling') grabs.reset(grabInput.held, 'Hands released from hang', 'Player')
        }
        leftAim.capture(grabs.left.phase === 'reaching' ? grabs.reachingPoint(LEFT_GRAB) : null, player.position)
        rightAim.capture(grabs.right.phase === 'reaching' ? grabs.reachingPoint(RIGHT_GRAB) : null, player.position)
        player.sampleImpacts(props)
        world.step()
        player.capturePosition()
        input.setSupport(player.supportHands)
        view.captureProps()
        accumulator -= STEP_SECONDS
      }

      const alpha = accumulator / STEP_SECONDS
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
        left ?? leftAim.render(leftHandPoint, rig.root.position, alpha),
        right ?? rightAim.render(rightHandPoint, rig.root.position, alpha),
        physicalVisible && physicalView ? physicalView : undefined,
        hybrid?.mode ? hybrid.recoveryBlend : physicalView?.ledgeBlend, (grabs.occupiedHands & ~seeking) | carry.reservedHands,
        hybrid?.postureActive)
      if (model && physicalView) physicalView.root.visible = false
      rig.root.visible = !!model || !physicalVisible
      cameraFeet.copy(rig.root.position)
      if (!model && recovery && hybrid) cameraFeet.lerp(recovery, hybrid.recoveryBlend)
      camera.update(view.camera, world, cameraFeet, dt, cameraHead?.getWorldPosition(headPosition))
      if (wind && windView) {
        if (paused) windView.reset()
        else windView.render(wind.storm, wind.support, view.camera, cameraFeet, dt)
      }
      view.render(now)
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
