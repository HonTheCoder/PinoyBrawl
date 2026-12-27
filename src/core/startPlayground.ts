import RAPIER from '@dimforge/rapier3d-compat'
import { MathUtils } from 'three'
import { PlaceholderRig } from '../animation/PlaceholderRig.ts'
import { OrbitCamera } from '../camera/OrbitCamera.ts'
import { PlayerController } from '../characters/PlayerController.ts'
import { PlaygroundInput } from '../input/PlaygroundInput.ts'
import { createPhysics, STEP_SECONDS } from '../physics/playgroundPhysics.ts'
import { PlaygroundView } from '../rendering/PlaygroundView.ts'
import { PlaygroundHud } from '../ui/PlaygroundHud.ts'

const MAX_STEPS_PER_FRAME = 6

export async function startPlayground(container: HTMLElement, signal: AbortSignal) {
  const hud = new PlaygroundHud(container)

  try {
    await RAPIER.init()
    if (signal.aborted) return

    const { world, props } = createPhysics()
    const player = new PlayerController(world)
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
    const camera = new OrbitCamera()
    const input = new PlaygroundInput(view.renderer.domElement, hud.captureButton,
      (x, y) => camera.look(x, y), (active) => hud.setCaptured(active), () => hud.captureError())
    hud.ready()

    let animationFrame = 0
    let lastFrame: number | undefined
    let accumulator = 0

    function frame(now: number) {
      const dt = Math.min((now - (lastFrame ?? now)) / 1000, STEP_SECONDS * MAX_STEPS_PER_FRAME)
      lastFrame = now
      accumulator += dt
      while (accumulator >= STEP_SECONDS) {
        player.move(input.read(), camera.yaw)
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
      rig.root.rotation.y = MathUtils.lerp(player.previousHeading, player.heading, alpha)
      rig.animate(dt, player.speed, player.grounded, player.sprinting, player.accelerationX, player.accelerationZ)
      camera.update(view.camera, world, rig.root.position, dt)
      view.render(alpha)
      hud.update(now, player)
      animationFrame = requestAnimationFrame(frame)
    }
    animationFrame = requestAnimationFrame(frame)

    signal.addEventListener('abort', () => {
      cancelAnimationFrame(animationFrame)
      input.dispose()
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
