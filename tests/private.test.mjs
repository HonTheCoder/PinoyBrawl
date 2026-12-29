import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startBattle } from '../apps/server/src/match.mjs'

test('four fighters share the arena, only valid inputs can move them and a missed packet stops a run', async t => {
  const game = await startBattle(4)
  t.after(() => game.dispose())
  for (let i=0;i<12;i++) game.step()
  const state = game.snapshot(true)
  assert.equal(state.players.length, 4)
  assert(state.players.every(p => p.ground && !p.pose.out && p.carry === -1))
  assert(state.props.length > 20)
  for (const [i,p] of state.players.entries()) {
    game.input(i,{ x: 100, y: 100, consciousness: 0, eliminations: 100, balance: 0, out: 'Knockout', pitch: Infinity, yaw: NaN, forward: 91, held: {}, heldStrike: { toString: 5 } })
    assert.equal(p.pose.balance, 100)
    assert.equal(p.pose.consciousness, 180)
    assert.equal(p.pose.eliminations, 0)
  }
  game.step()
  const idle = game.snapshot()
  for (const [i,p] of idle.players.entries()) {
    assert(!p.pose.out)
    assert.equal(p.pose.balance, 100)
    assert.equal(p.pose.consciousness, 180)
    assert.equal(p.pose.eliminations, 0)
    assert(Math.abs(p.p[0]-state.players[i].p[0]) < .001)
  }
  game.input(0,{forward:1, yaw:Math.PI/2})
  for(let i=0;i<65;i++) game.step()
  const stopped = game.snapshot().players[0]
  assert(stopped.p[0] > state.players[0].p[0]+.4)
  assert(stopped.speed < .1)
  assert(game.snapshot().props.length === 0)
  assert(game.snapshot(true).props.length === state.props.length)
})

test('two online players see the same charged strike, cooldown, and ring out', async t => {
  const game = await startBattle(2)
  t.after(() => game.dispose())
  const yaw = Math.PI / 2
  for (let i=0;i<120;i++) {
    game.input(0, { yaw, forward: i<23 ? 1 : 0, strike: i===26 ? 2 : 0, heldStrike: i>=26 && i<71 ? 2 : 0 })
    game.input(1, { yaw: -yaw, forward: i<23 ? 1 : 0 })
    game.step()
  }
  const state = game.snapshot()
  assert(state.events.some(e => e.type === 'heavy' && e.who === 1))
  assert(state.players[1].pose.balance < 50)
  assert(state.players[1].body?.length === 11)
  assert.equal(game.snapshot().events.length, 0)
  assert(!game.finished)
  for (let i=0;i<620 && !game.finished;i++) {
    game.input(1,{yaw:-yaw,right:-1,sprint:true,jump:i%52===0})
    game.step()
  }
  assert(game.finished)
  assert.equal(game.snapshot().players[1].pose.out,'Ring out')
})

test('the server owns the slipper pickup, recall and final release', async t => {
  const game = await startBattle(2)
  t.after(() => game.dispose())
  const { duel } = game
  const yaw = Math.PI / 2
  const slipper = duel.drops.items[0]
  duel.drops.order.splice(0,4,...duel.drops.items)
  slipper.origin.set(-.85,0,.2)
  duel.tick = 1019
  const step = (input = {}) => { game.input(0,{yaw,...input}); game.step() }
  for (let i=0;i<205;i++) step()
  assert.equal(game.snapshot().players[0].offer,'Tsinelas')
  step({pickup:true})
  step({released:true})
  const id = game.snapshot().players[0].carry
  assert(id >= 0)
  for (let i=0;i<45;i++) step()
  step({strike:2})
  assert.equal(game.snapshot().players[0].carry,-1)
  for(let i=0;i<74;i++) step()
  assert.equal(game.snapshot().players[0].carry,id)
  step({released:true})
  assert.equal(game.snapshot().players[0].carry,-1)
  for(let i=0;i<80;i++) step()
  assert.equal(game.snapshot().players[0].carry,-1)
})
