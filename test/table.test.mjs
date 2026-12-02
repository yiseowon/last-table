import assert from 'node:assert/strict'
import {once} from 'node:events'
import {test} from 'node:test'
import {newTable, playCards, challenge, settle, finish, publicState} from '../table.mjs'
import {createServer} from '../server.mjs'

const first = () => 0

test('deals six to each seat from one 14-card deck and hides the other hand and penalty positions', () => {
  const game = newTable(first)
  const deck = game.hands.host.concat(game.hands.guest, game.undealt)
  assert.equal(new Set(deck.map(card => card.id)).size, 14)
  assert.deepEqual(Object.fromEntries(['K','Q','J','W'].map(rank => [rank, deck.filter(card => card.rank === rank).length])), {K: 4, Q: 4, J: 4, W: 2})
  assert.equal(game.hands.host.length, 6)
  assert.equal(game.hands.guest.length, 6)
  assert.equal(game.undealt.length, 2)
  const data = publicState(game, 'host')
  assert.equal(data.hand.length, 6)
  assert.equal(data.counts.guest, 6)
  assert.equal(data.hands, undefined)
  assert.equal(data.lights, undefined)
})

test('a genuine card or wild targets the caller, and a mixed bluff targets the sender', () => {
  const game = newTable(first)
  game.hands.host = [{id: 'K1', rank: 'K'}, {id: 'W1', rank: 'W'}, {id: 'J1', rank: 'J'}]
  assert.throws(() => playCards(game, 'guest', ['K1']), /차례/)
  assert.throws(() => playCards(game, 'host', ['K1','K1']), /카드/)
  assert.throws(() => playCards(game, 'host', ['K1','W1','J1','X']), /1~3/)
  playCards(game, 'host', ['K1', 'W1'])
  assert.deepEqual(publicState(game, 'guest').last, {role: 'host', count: 2})
  challenge(game, 'guest')
  assert.equal(game.verdict.target, 'guest')
  assert.equal(game.verdict.truth, true)
  settle(game)
  assert.equal(game.winner, 'host')
  finish(game, first)
  assert.equal(game.phase, 'ended')
  assert.deepEqual(game.score, {host: 1, guest: 0})

  const bluff = newTable(() => 1)
  bluff.rank = 'K'
  bluff.hands.host = [{id: 'K1', rank: 'K'}, {id: 'J1', rank: 'J'}]
  playCards(bluff, 'host', ['K1','J1'])
  challenge(bluff, 'guest')
  assert.equal(bluff.verdict.target, 'host')
  assert.equal(bluff.verdict.truth, false)
  settle(bluff)
  assert.equal(bluff.verdict.hit, false)
  finish(bluff, first)
  assert.equal(bluff.used.host, 1)
  assert.equal(bluff.turn, 'host')
  assert.equal(bluff.round, 2)
})

test('the final play always gets a response and accepting it risks a penalty', () => {
  const game = newTable(first)
  game.hands.host = [{id: 'K1', rank: 'K'}]
  playCards(game, 'host', ['K1'])
  assert.equal(game.phase, 'playing')
  assert.throws(() => playCards(game, 'guest', [game.hands.guest[0].id]), /지목/)
  challenge(game, 'guest', true)
  assert.equal(game.verdict.target, 'guest')
  assert.equal(game.verdict.reason, 'accepted')
  assert.deepEqual(game.verdict.ranks, [])
})

test('room links reserve exactly two seats, reconnect, isolate hands, and reject stale actions', async t => {
  const server = await createServer({hostKey: 'test-host', draw: first, delays: [5, 5]})
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const api = (path, data, token) => fetch(url + path, {
    method: data ? 'POST' : 'GET',
    headers: {'Content-Type': 'application/json', ...(token ? {Authorization: 'Bearer ' + token} : {})},
    body: data ? JSON.stringify(data) : undefined,
  })
  assert.equal((await api('/api/rooms', {name: 'Host'})).status, 403)
  const host = await (await api('/api/rooms', {name: 'Host', key: 'test-host'})).json()
  assert.equal(host.state.role, 'host')
  assert.equal((await api('/api/portrait/guest.jpg')).status, 401)
  const guestBody = {name: 'Guest', invite: host.state.invite, token: 'x'.repeat(43)}
  const guest = await (await api('/api/join', guestBody)).json()
  assert.equal(guest.state.role, 'guest')
  assert.equal(guest.state.invite, undefined)
  assert.equal((await api('/api/join', guestBody)).status, 200)
  assert.equal((await api('/api/join', {...guestBody, token: 'y'.repeat(43)})).status, 409)
  const hostCurrent = await (await api('/api/state', null, host.token)).json()
  const started = await (await api('/api/action', {kind:'start', revision: hostCurrent.revision}, host.token)).json()
  const guestCurrent = await (await api('/api/state', null, guest.token)).json()
  assert.equal(started.game.hand.length, 6)
  assert.equal(guestCurrent.game.hand.length, 6)
  assert.ok(started.game.hand.every(card => !guestCurrent.game.hand.some(other => card.id === other.id)))
  const move = {kind: 'play', cards: [started.game.hand[0].id], revision: started.revision}
  assert.equal((await api('/api/action', move, host.token)).status, 200)
  assert.equal((await api('/api/action', move, host.token)).status, 409)
  const pending = await (await api('/api/state', null, guest.token)).json()
  assert.equal(pending.game.last.count, 1)
  assert.equal(pending.game.last.ranks, undefined)
  const verdict = await (await api('/api/action', {kind: 'challenge', revision: pending.revision}, guest.token)).json()
  assert.equal(verdict.game.phase, 'reveal')
  await new Promise(resolve => setTimeout(resolve, 35))
  const ended = await (await api('/api/state', null, guest.token)).json()
  assert.equal(ended.game.phase, 'ended')
  const again = await (await api('/api/action', {kind: 'start', revision: ended.revision}, host.token)).json()
  assert.equal(again.game.turn, 'guest')
  assert.equal(again.game.match, 2)
})

test('the Pages origin can reach room APIs through the HTTPS bridge while other origins are rejected', async t => {
  const pagesUrl = 'https://example.github.io/last-table/'
  const origin = new URL(pagesUrl).origin
  const foreign = 'https://other.github.io'
  const server = await createServer({hostKey: 'test-host', pagesUrl})
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const preflight = await fetch(url + '/api/rooms', {
    method: 'OPTIONS',
    headers: {Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'},
  })
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
  const rejected = await fetch(url + '/api/rooms', {method: 'OPTIONS', headers: {Origin: foreign}})
  assert.equal(rejected.status, 403)
  assert.equal(rejected.headers.get('access-control-allow-origin'), null)
  const created = await fetch(url + '/api/rooms', {
    method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json'},
    body: JSON.stringify({key: 'test-host'}),
  })
  assert.equal(created.status, 201)
  assert.equal(created.headers.get('access-control-allow-origin'), origin)
  const {state} = await created.json()
  assert.equal(state.pagesUrl, pagesUrl)
  const portrait = await fetch(url + '/api/portrait/host.jpg', {headers: {Origin: origin}})
  assert.equal(portrait.status, 401)
  assert.equal(portrait.headers.get('access-control-allow-origin'), origin)
})
