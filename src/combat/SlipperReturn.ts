import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3 } from 'three'
import type { PropCarry } from '../interactions/PropCarry.ts'
import { PLAYER_GROUPS, type GrabbableProp } from '../physics/playgroundPhysics.ts'
import { along, type Contact } from './Contact.ts'
import type { Fighter } from './Fighter.ts'

// One physical slipper per pickup. After the flight it pops back into
// the glove, never flying backwards through walls or hitting twice.
export class SlipperReturn {
  prop: GrabbableProp | null = null
  private due = 0
  private readonly point = new Vector3()
  private readonly eye = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly up = new Vector3(0, 1, 0)

  reserve(prop: GrabbableProp, tick: number) {
    this.prop = prop
    prop.equipped = true
    this.due = tick + 54
  }

  cancel() {
    if (this.prop) this.prop.equipped = false
    this.prop = null
  }

  disarm(carry: PropCarry, tick: number) {
    const prop = carry.state.prop
    carry.cancel('Knockdown', 'Player')
    if (prop?.weapon === 'tsinelas') this.reserve(prop, tick)
  }

  step(tick: number, fighter: Fighter, carry: PropCarry, world: RAPIER.World, contact: Contact) {
    const prop = this.prop
    if (!prop || tick < this.due || !fighter.ready || fighter.attack || carry.state.prop) return
    const { actor, aim } = fighter
    const { body, collider } = prop
    const yaw = Math.atan2(aim.x, aim.z)
    const p = along(this.point, actor.position, yaw, -.33, 1.14, .46)
    const eye = along(this.eye, actor.position, yaw, 0, 1.3, 0)
    this.rotation.setFromAxisAngle(this.up, yaw)
    if (!contact.clear(eye, p, body) || world.intersectionWithShape(p, this.rotation, collider.shape,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, PLAYER_GROUPS, undefined, body)) return
    const previous = body.translation(), rotation = body.rotation()
    body.setTranslation(p, true)
    body.setRotation(this.rotation, true)
    world.propagateModifiedBodyPositionsToColliders()
    prop.equipped = false
    if (!carry.claim(prop, actor, aim)) {
      prop.equipped = true
      body.setTranslation(previous, true)
      body.setRotation(rotation, true)
      world.propagateModifiedBodyPositionsToColliders()
      return
    }
    body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    contact.emit('return', p, aim, 15, fighter, 'tsinelas')
    this.prop = null
  }
}
