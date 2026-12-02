import {randomInt} from 'node:crypto'

const seats = ['host', 'guest']
const ranks = ['K', 'Q', 'J']
const suits = ['♠', '♥', '♣', '♦']
export const other = role => role === 'host' ? 'guest' : 'host'
const pick = (draw, count) => draw(count) % count

function deal(game, draw) {
  const deck = ranks.flatMap(rank => suits.map((suit, index) => ({id: rank + index, rank, suit})))
  deck.push({id: 'W0', rank: 'W', suit: '★'}, {id: 'W1', rank: 'W', suit: '☆'})
  for (let cursor = deck.length - 1; cursor > 0; cursor--) {
    const index = pick(draw, cursor + 1)
    ;[deck[cursor], deck[index]] = [deck[index], deck[cursor]]
  }
  game.rank = ranks[pick(draw, ranks.length)]
  game.hands = {host: deck.slice(0, 6), guest: deck.slice(6, 12)}
  game.undealt = deck.slice(12)
  game.last = null
  game.phase = 'playing'
  game.verdict = null
}

export function newTable(draw = randomInt, previous) {
  const match = (previous?.match ?? 0) + 1
  const game = {
    match,
    round: 1,
    score: previous?.score ?? {host: 0, guest: 0},
    turn: match % 2 ? 'host' : 'guest',
    used: {host: 0, guest: 0},
    lights: {host: pick(draw, 6) + 1, guest: pick(draw, 6) + 1},
    winner: null,
  }
  deal(game, draw)
  return game
}

function checkTurn(game, role) {
  if (game.phase !== 'playing' || game.turn !== role) throw new Error('지금은 내 차례가 아니에요.')
}

export function playCards(game, role, ids) {
  checkTurn(game, role)
  if (game.last?.final) throw new Error('상대의 마지막 패는 지목하거나 인정해 주세요.')
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 3) throw new Error('카드를 1~3장 골라 주세요.')
  const hand = game.hands[role]
  const unique = new Set(ids)
  const cards = hand.filter(card => unique.has(card.id))
  if (cards.length !== ids.length) throw new Error('손에 있는 카드를 한 번씩만 낼 수 있어요.')
  game.hands[role] = hand.filter(card => !unique.has(card.id))
  game.last = {role, cards, final: game.hands[role].length === 0}
  game.turn = other(role)
}

export function challenge(game, role, accept = false) {
  checkTurn(game, role)
  if (!game.last || (accept && !game.last.final)) throw new Error('먼저 상대가 카드를 내야 해요.')
  const truth = game.last.cards.every(card => card.rank === game.rank || card.rank === 'W')
  game.verdict = {
    reason: accept ? 'accepted' : 'challenge',
    truth: accept ? null : truth,
    caller: role,
    target: accept || truth ? role : game.last.role,
    ranks: accept ? [] : game.last.cards.map(card => card.rank),
  }
  game.phase = 'reveal'
}

export function settle(game) {
  const {target} = game.verdict
  const step = ++game.used[target]
  const hit = step === game.lights[target]
  Object.assign(game.verdict, {step, hit})
  game.phase = 'result'
  if (hit) game.winner = other(target)
}

export function finish(game, draw) {
  if (game.winner) {
    game.score = {...game.score, [game.winner]: game.score[game.winner] + 1}
    game.phase = 'ended'
    return
  }
  game.round++
  game.turn = game.verdict.target
  deal(game, draw)
}

export function publicState(game, role) {
  const {match, round, rank, turn, used, phase, score, winner, verdict} = game
  const last = game.last ? {role: game.last.role, count: game.last.cards.length} : null
  if (last && game.last.final) last.final = true
  return {
    match, round, rank, turn, used, phase, score, winner, verdict, last,
    hand: game.hands[role],
    counts: Object.fromEntries(seats.map(seat => [seat, game.hands[seat].length])),
  }
}
