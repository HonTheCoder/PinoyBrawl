import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils, Vector3 } from 'three'
import { PlaceholderRig } from '../animation/PlaceholderRig.ts'
import { OrbitCamera } from '../camera/OrbitCamera.ts'
import { PlayerController } from '../characters/PlayerController.ts'
import { LEFT_GRAB, PlaygroundInput, RIGHT_GRAB } from '../input/PlaygroundInput.ts'
import { PropCarry } from '../interactions/PropCarry.ts'
import { StickyHands } from '../interactions/StickyHands.ts'
import { createPhysics, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import { PlaygroundView } from '../rendering/PlaygroundView.ts'
import { HybridRagdollView } from '../rendering/HybridRagdollView.ts'
import { PlaygroundHud } from '../ui/PlaygroundHud.ts'

const MAX_STEPS_PER_FRAME = 6

export async function startPlayground(container: HTMLElement, signal: AbortSignal) {
  const enableHybrid = import.meta.env.DEV && new URLSearchParams(location.search).get('hybrid') === '1'
  const hud = new PlaygroundHud(container, enableHybrid)

  try {
    await RAPIER.init()
    if (signal.aborted) return

    const { world, props, surfaces } = createPhysics()
    const player = new PlayerController(world, enableHybrid)
    world.step() // Populate Rapier's query structures before the first controller or camera query.

    let view: PlaygroundView
    try {
      view = new PlaygroundView(container, props)
    } catch (error) {
      world.free()
      throw error
    }

    const rig = new PlaceholderRig()
    view.scene.add(rig.root)
    const hybrid = player.hybrid
    const physicalView = hybrid ? new HybridRagdollView(hybrid) : null
    if (physicalView) view.scene.add(physicalView.root)
    const camera = new OrbitCamera()
    const grabs = new StickyHands(world, props, surfaces)
    const carry = new PropCarry(world, props)
    const limitTravel = (movement: RAPIER.Vector) => {
      grabs.limitTravel(movement)
      carry.limitTravel(player.position, movement)
    }
    const aim = new Vector3()
    const leftHandPoint = new Vector3()
    const rightHandPoint = new Vector3()
    const cameraFeet = new Vector3()
    const testImpact = new Vector3()
    const noReaction = new Vector3()
    let testKnockdown = false
    const manualFacing = { active: false, pairedMass: 0, carrying: false }
    const input = new PlaygroundInput(view.renderer.domElement, hud.captureButton,
      (x, y) => camera.look(x, y), (active) => hud.setCaptured(active), () => hud.captureError(),
      hybrid ? () => { testKnockdown = true } : undefined)
    hud.ready()

    let animationFrame = 0
    let lastFrame: number | undefined
    let accumulator = 0
    let carryHeading = 0
    let carryPoseWeight = 0

    function frame(now: number) {
      const dt = Math.min((now - (lastFrame ?? now)) / 1000, STEP_SECONDS * MAX_STEPS_PER_FRAME)
      lastFrame = now
      accumulator += dt
      while (accumulator >= STEP_SECONDS) {
        const controls = input.read()
        const grabInput = input.readGrabs(carry.reservedHands)
        const carryInput = input.readCarry()
        camera.aimDirection(aim)
        const impact = testKnockdown ? testImpact.set(aim.x, 0, aim.z).normalize().multiplyScalar(2.6).setY(0.7)
          : player.propImpact()
        testKnockdown = false
        if (player.needsReset()) {
          grabs.reset(grabInput.held)
          carry.cancel('Player reset', 'Player')
          input.cancelCarryPress()
          player.reset()
        } else {
          if (impact && player.knockDown(impact)) {
            grabs.reset(grabInput.held, 'Knockdown', 'Player')
            carry.cancel('Knockdown', 'Player')
            input.cancelCarryPress()
          }
          const acceptsGrips = !hybrid?.mode || hybrid.mode === 'Hanging'
          if (!hybrid?.mode) {
            carry.step(carryInput, grabInput.active, grabInput.held | grabs.occupiedHands, player, aim, grabInput.interruption)
          }
          const reaction = acceptsGrips ? grabs.step(grabInput, player, aim, carry.reservedHands, carry.state.prop) : noReaction
          if (hybrid?.mode) input.cancelCarryPress()
          manualFacing.active = acceptsGrips && (grabInput.held & ~carry.reservedHands) !== 0
          manualFacing.pairedMass = grabs.pairedLoadMass
          manualFacing.carrying = Boolean(carry.reservedHands)
          player.move(controls, camera.yaw, reaction, acceptsGrips ? grabs.leftAnchor : null,
            acceptsGrips ? grabs.rightAnchor : null, aim.y, limitTravel, manualFacing,
            [grabs.reachingPoint(LEFT_GRAB), grabs.reachingPoint(RIGHT_GRAB)])
          if (hybrid) grabs.rejectSurfaceGrips(hybrid.readRejectedGrips())
          if (acceptsGrips && hybrid?.mode === 'Falling') grabs.reset(grabInput.held, 'Hands released from hang', 'Player')
        }
        player.sampleImpacts(props)
        world.step()
        player.capturePosition()
        view.captureProps()
        accumulator -= STEP_SECONDS
      }

      const alpha = accumulator / STEP_SECONDS
      const previous = player.previousPosition
      const current = player.position
      rig.root.position.set(MathUtils.lerp(previous.x, current.x, alpha),
        MathUtils.lerp(previous.y, current.y, alpha), MathUtils.lerp(previous.z, current.z, alpha))
      const movementHeading = MathUtils.lerp(player.previousHeading, player.heading, alpha)
      if (carry.reservedHands) carryHeading = carry.heading
      carryPoseWeight = MathUtils.damp(carryPoseWeight, carry.reservedHands ? 1 : 0, 18, dt)
      const carryAngle = carryHeading - movementHeading
      rig.root.rotation.y = movementHeading + Math.atan2(Math.sin(carryAngle), Math.cos(carryAngle)) * carryPoseWeight
      const loadMass = carry.state.prop?.body.isValid() ? carry.state.prop.body.mass() : grabs.pairedLoadMass
      rig.animate(dt, player.speed, player.grounded, player.sprinting, player.accelerationX, player.accelerationZ,
        player.support === 'Suspended' ? player.hang.velocity : null, loadMass, player.hang.pulling === 'Climbing',
        player.isPhysicalHanging ? player.hangAcceleration : null, player.hang.loadBias)
      view.prepareProps(alpha, grabs.left, grabs.right, carry.state.prop)
      const left = view.handPoint(carry.leftTarget ?? (grabs.left.phase === 'ready' ? null : grabs.left.target), leftHandPoint)
      const right = view.handPoint(carry.rightTarget ?? (grabs.right.phase === 'ready' ? null : grabs.right.target), rightHandPoint)
      rig.poseHands(dt,
        left ?? (grabs.left.reachPoint
          ? leftHandPoint.copy(grabs.left.reachPoint).add(rig.root.position).sub(previous) : null),
        right ?? (grabs.right.reachPoint
          ? rightHandPoint.copy(grabs.right.reachPoint).add(rig.root.position).sub(previous) : null))
      const recovery = player.recoveryPosition
      const physicalVisible = physicalView?.update(Boolean(hybrid?.mode), alpha, player.heading, dt, recovery,
        hybrid?.recoveryBlend ?? 0, player.hang.ledgePhase ? rig.root.position : null)
      rig.root.visible = !physicalVisible
      cameraFeet.copy(rig.root.position)
      if (recovery && hybrid) cameraFeet.lerp(recovery, hybrid.recoveryBlend)
      camera.update(view.camera, world, cameraFeet, dt)
      view.render()
      hud.update(now, player, grabs.left, grabs.right, carry.state, camera.aimDegrees, rig)
      animationFrame = requestAnimationFrame(frame)
    }
    animationFrame = requestAnimationFrame(frame)

    signal.addEventListener('abort', () => {
      cancelAnimationFrame(animationFrame)
      input.dispose()
      grabs.reset(0, 'Session ended', 'Session')
      carry.cancel()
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
