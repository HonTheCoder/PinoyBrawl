import assert from 'node:assert/strict'
import { test } from 'node:test'
import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { LEFT_GRAB, RIGHT_GRAB } from '../src/input/PlaygroundInput.ts'
import { StickyHands } from '../src/interactions/StickyHands.ts'
import { PropCarry } from '../src/interactions/PropCarry.ts'
import { createPhysics } from '../src/physics/playgroundPhysics.ts'

await RAPIER.init()

const pose = z => ({ position: new Vector3(0, 0, z), previousPosition: new Vector3(0, 0, z), heading: 0 })
const forward = new Vector3(0, 0, 1)
const both = LEFT_GRAB | RIGHT_GRAB

test('a new grip during recovery waits for control to return, while the continuously held hand stays gated', t => {
  const { world, props, surfaces } = createPhysics()
  t.after(() => world.free())
  world.step()
  const hands = new StickyHands(world, props, surfaces)
  const player = pose(6.9)
  const tick = (held, released, acceptsGrips) =>
    hands.step({ held, released, active: true }, player, forward, 0, null, acceptsGrips)
  for (let i = 0; i < 12; i++) tick(both, 0, true)
  assert.equal(hands.occupiedHands, both)
  for (const hand of [LEFT_GRAB, RIGHT_GRAB]) {
    hands.reset(both, 'Knockdown', 'Player')
    // A quick release and second press can also arrive in the same input sample.
    tick(hand === LEFT_GRAB ? RIGHT_GRAB : both, hand, false)
    for (let i = 0; i < 20; i++) tick(both, 0, false)
    assert.equal(hands.occupiedHands, 0)
    for (let i = 0; i < 12; i++) tick(both, 0, true)
    assert.equal(hands.occupiedHands, hand)
    tick(hand, both ^ hand, true)
    for (let i = 0; i < 12; i++) tick(both, 0, true)
    assert.equal(hands.occupiedHands, both)
  }
})

test('losing a load while F is held consumes that release and preserves the next tap after capture loss', t => {
  const { world, props } = createPhysics()
  t.after(() => world.free())
  world.step()
  const player = pose(2)
  const carry = new PropCarry(world, props)
  const tap = () => carry.step({ heldSeconds: null, releasedSeconds: 0.05, cancelled: false }, true, 0, player, forward)
  tap()
  const crate = carry.state.prop
  assert.equal(crate.label, 'Center crate')
  for (const cancel of [false, true]) {
    crate.body.setEnabled(false)
    carry.step({ heldSeconds: 0.04, releasedSeconds: null, cancelled: false }, true, 0, player, forward)
    assert.equal(carry.reservedHands, 0)
    crate.body.setEnabled(true)
    world.step()
    if (cancel) carry.step({ heldSeconds: null, releasedSeconds: null, cancelled: true }, false, 0, player, forward)
    else tap()
    assert.equal(carry.state.prop, null)
    tap()
    assert.equal(carry.state.prop?.label, crate.label)
  }
})
