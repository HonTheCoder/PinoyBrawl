import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { PerspectiveCamera, Vector3Like } from 'three'
import type { PropCarry } from '../interactions/PropCarry.ts'
import type { InteractionPose } from '../interactions/PropTargeting.ts'
import type { StickyHands } from '../interactions/StickyHands.ts'
import type { Duel } from '../combat/Duel.ts'
import { CAMERA_GROUPS } from '../physics/playgroundPhysics.ts'

export class InteractionCue {
  private readonly markers: HTMLElement[]
  private readonly prompt = document.createElement('div')
  private readonly name = document.createElement('span')
  private readonly point = new Vector3()
  private readonly crown = new Vector3()
  private readonly direction = new Vector3()
  private readonly ray = new RAPIER.Ray(new Vector3(), new Vector3())

  constructor(container: HTMLElement) {
    const key = document.createElement('kbd')
    key.textContent = 'F'
    this.prompt.className = 'pickup-cue'
    this.prompt.hidden = true
    this.prompt.append(key, this.name)
    container.append(this.prompt)
    this.markers = ['reach', 'reach', 'throw'].map(kind => {
      const marker = document.createElement('span')
      marker.className = 'aim-cue aim-' + kind
      marker.hidden = true
      marker.setAttribute('aria-hidden', 'true')
      container.append(marker)
      return marker
    })
  }

  hide() {
    this.prompt.hidden = true
    for (const marker of this.markers) marker.hidden = true
  }

  update(camera: PerspectiveCamera, world: RAPIER.World, hands: StickyHands, carry: PropCarry,
    player: InteractionPose, aim: Vector3Like, duel?: Duel | null) {
    if (!document.pointerLockElement) return this.hide()
    if (duel?.pickup && !duel.result) {
      if (this.name.textContent !== duel.pickup.label) this.name.textContent = duel.pickup.label
      this.prompt.classList.toggle('weapon', !!duel.pickup.weapon)
      this.place(this.prompt, camera, world, duel.pickupPoint, player.position)
    } else this.prompt.hidden = true
    for (const [i, hand] of [hands.left, hands.right].entries()) {
      const point = hand.phase === 'reaching' ? hand.target?.point ?? null : null
      this.place(this.markers[i], camera, world, point)
    }
    const status = carry.previewThrow(this.point, player, aim)
    const ring = this.markers[2]
    this.place(ring, camera, world, status && this.point)
    if (status) {
      ring.style.setProperty('--charge', carry.state.charge + 'turn')
      ring.classList.toggle('blocked', status === 'blocked')
    }
  }

  private place(marker: HTMLElement, camera: PerspectiveCamera, world: RAPIER.World, point: Vector3Like | null,
    player?: Vector3Like) {
    if (!point) {
      marker.hidden = true
      return
    }
    const direction = this.direction.copy(point).sub(camera.position)
    const distance = direction.length()
    this.ray.origin = camera.position
    this.ray.dir = direction.normalize()
    const screen = this.point.copy(point).project(camera)
    // An off-axis shoulder may see a wall between the eye and a valid grip.
    marker.hidden = Math.abs(screen.z) > 1 || Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1
      || !!world.castRay(this.ray, Math.max(0, distance - 0.03), true, RAPIER.QueryFilterFlags.ONLY_FIXED, CAMERA_GROUPS)
    if (marker.hidden) return
    if (player) {
      // A low crate directly ahead projects behind the player's head.
      // Lift only labels in that column, keeping the chevron over the item.
      const crown = this.crown.copy(player).setY(player.y + 1.84)
      const width = camera.projectionMatrix.elements[0] / Math.max(1, crown.distanceTo(camera.position))
      crown.project(camera)
      const across = Math.abs(screen.x - crown.x) / width
      if (Math.abs(crown.z) < 1 && crown.y > screen.y && across < 1.2) {
        const weight = Math.min(1, (1.2 - across) / .52)
        screen.y += Math.max(0, Math.min(.48, crown.y) - screen.y) * weight
      }
    }
    marker.style.left = (50 + screen.x * 50) + '%'
    marker.style.top = (50 - screen.y * 50) + '%'
  }
}
