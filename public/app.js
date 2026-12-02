import {createScene} from './scene.js'

const el = id => document.getElementById(id)
const ranks = {K: '킹', Q: '퀸', J: '잭', W: '조커'}
const roleLabel = {host: '방장', guest: '게스트'}
const other = role => role === 'host' ? 'guest' : 'host'
const params = new URLSearchParams(location.hash.slice(1))
const hostKey = params.get('host') ?? ''
const invitation = params.get('join') ?? ''
const bridge = params.get('server') ?? ''
// Opening an invite or host link in an existing tab can change only the fragment.
window.addEventListener('hashchange', () => location.reload())
const apiOrigin = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(bridge) ? bridge : location.origin
const badBridge = Boolean(bridge && apiOrigin !== bridge)
const storageKey = 'last-table:' + (bridge ? bridge + ':' : '') + (invitation || (hostKey ? 'host:' + hostKey.slice(0, 12) : 'local'))
const selected = new Set()
const portraitURLs = []
let token = localStorage.getItem(storageKey) || ''
let state = null
let busy = false
let scene = null
let wide = false
let loadedPortraits = false
let handRenderKey = ''
let stageKey = ''
let cardKey = ''
let resultTimer = 0
let noticeTimer = 0
let audio = null
let soundEnabled = false

try {
  scene = createScene(el('scene'))
  scene.setSpectator(true)
} catch (error) {
  el('render-warning').hidden = false
  console.warn('3D rendering unavailable', error)
}

function showNotice(message) {
  el('notice').textContent = message
  el('notice').hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { el('notice').hidden = true }, 2800)
}

function sound(type) {
  if (!soundEnabled || !audio) return
  const notes = {card: [150, 195], reveal: [294, 220, 147], safe: [294, 392, 523], end: [130, 98, 65]}
  for (const [index, frequency] of (notes[type] || [392]).entries()) {
    const start = audio.currentTime + index * 0.085
    const tone = audio.createOscillator()
    const gain = audio.createGain()
    tone.type = 'sine'
    tone.frequency.value = frequency
    gain.gain.setValueAtTime(.0001, start)
    gain.gain.exponentialRampToValueAtTime(.16, start + .016)
    gain.gain.exponentialRampToValueAtTime(.0001, start + .19)
    tone.connect(gain).connect(audio.destination)
    tone.start(start)
    tone.stop(start + .2)
  }
}

async function api(path, data, auth = token) {
  const response = await fetch(apiOrigin + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      ...(auth ? {Authorization: 'Bearer ' + auth} : {}),
      ...(data ? {'Content-Type': 'application/json'} : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(8500),
    redirect: 'error',
  })
  const payload = await response.json()
  if (!response.ok) throw Object.assign(new Error(payload.error), {status: response.status})
  return payload
}

async function preparePortraits() {
  if (loadedPortraits || !scene || !state?.customFaces) return
  loadedPortraits = true
  try {
    await Promise.all(['host', 'guest'].map(async role => {
      const [model, texture] = await Promise.all([
        api('/api/portrait/' + role + '.json'),
        fetch(apiOrigin + '/api/portrait/' + role + '.jpg', {
          headers: {Authorization: 'Bearer ' + token},
          signal: AbortSignal.timeout(8500),
          redirect: 'error',
        }),
      ])
      if (!texture.ok) throw new Error('texture response ' + texture.status)
      const url = URL.createObjectURL(await texture.blob())
      portraitURLs.push(url)
      await scene.setModel(role, model, url)
    }))
  } catch (error) {
    loadedPortraits = false
    console.warn('Could not load a portrait', error)
    showNotice('얼굴을 불러오지 못했어요. 잠시 뒤 다시 시도해요.')
  }
}
window.addEventListener('pagehide', event => {
  if (!event.persisted) portraitURLs.forEach(url => URL.revokeObjectURL(url))
})

function setConnection(connected) {
  const label = el('connection')
  label.hidden = !token
  label.classList.toggle('offline', !connected)
  label.lastElementChild.textContent = connected ? '연결됨' : '재연결 중'
}

function commit(next) {
  if (state && next.revision < state.revision) return
  const changed = !state || next.revision !== state.revision || next.shareOrigin !== state.shareOrigin
  state = next
  setConnection(true)
  if (changed) render()
  void preparePortraits()
}

function makeSeat(role, name) {
  const row = document.createElement('div')
  row.className = 'seat-row'
  const label = document.createElement('span')
  label.textContent = roleLabel[role]
  const text = document.createElement('b')
  text.textContent = name || '빈자리'
  row.append(label, text)
  return row
}

function inviteLink() {
  if (state.pagesUrl && state.shareOrigin) {
    const url = new URL(state.pagesUrl)
    url.hash = new URLSearchParams({join: state.invite, server: state.shareOrigin}).toString()
    return url.href
  }
  return (state.shareOrigin ?? location.origin) + '/#join=' + state.invite
}

function renderLobby() {
  el('game').hidden = true
  el('lobby').hidden = false
  el('camera').hidden = true
  document.body.dataset.view = 'lobby'
  scene?.setSpectator(true)

  const form = el('entry-form')
  const details = el('room-details')
  form.hidden = Boolean(state) || badBridge || (!hostKey && !invitation)
  details.hidden = !state
  if (!state) {
    el('room-label').textContent = invitation ? '초대받은 자리' : '친구와 1대1'
    el('room-heading').textContent = badBridge ? '초대 링크 확인' : invitation ? '친구의 테이블' : hostKey ? '자리를 잡으세요' : '초대 링크로 입장'
    el('room-hint').textContent = badBridge ? '주소에서 게임 서버를 확인할 수 없어요. 방장에게 새 링크를 받아 주세요.' : invitation ? '닉네임을 정하고 맞은편 자리에 앉으세요.' : hostKey ? '방을 만들고 친구를 초대하세요.' : '방장이 게임 안에서 복사한 초대 링크를 열어 주세요.'
    el('entry').textContent = invitation ? '게임 입장' : '방 만들기'
    el('entry').disabled = busy
    return
  }
  const isHost = state.role === 'host'
  const ready = Boolean(state.players.guest)
  el('room-label').textContent = isHost ? '방장 · 대기실' : '게스트 · 대기실'
  el('room-heading').textContent = ready ? '두 자리 모두 찼어요' : '친구를 기다리는 중'
  el('room-hint').textContent = ready
    ? isHost ? '준비됐으면 게임을 시작하세요.' : '방장이 게임을 시작하면 카드가 나와요.'
    : !state.shareOrigin && ['127.0.0.1', 'localhost'].includes(location.hostname)
      ? '이 주소의 초대 링크는 이 컴퓨터에서 열 수 있어요.'
      : '초대 링크를 친구에게 보내 주세요.'
  el('lobby-players').replaceChildren(...Object.entries(state.players).map(([role, name]) => makeSeat(role, name)))
  el('invite').hidden = !isHost
  el('start').hidden = !isHost
  el('start').disabled = !ready || busy
  if (isHost) el('invite-url').value = inviteLink()
}

function cardElement(card, disabled) {
  const button = document.createElement('button')
  const label = card.rank === 'W' ? '✦' : card.rank
  button.type = 'button'
  button.className = 'card' + (card.rank === 'W' ? ' wild' : /[♥♦]/.test(card.suit) ? ' red' : '')
  button.dataset.card = card.id
  button.setAttribute('aria-label', [ranks[card.rank], card.suit].join(' '))
  button.setAttribute('aria-pressed', selected.has(card.id))
  button.disabled = disabled
  for (const edge of ['top', 'bottom']) {
    const corner = document.createElement('span')
    corner.className = 'corner ' + edge
    corner.setAttribute('aria-hidden', 'true')
    corner.append(label, document.createElement('br'), card.suit)
    button.append(corner)
  }
  const center = document.createElement('span')
  center.setAttribute('aria-hidden', 'true')
  center.textContent = card.rank === 'W' ? card.suit : card.rank
  button.append(center)
  return button
}

function updateControls() {
  const {game, role} = state
  const canAct = game.phase === 'playing' && game.turn === role && !busy
  const canPlay = canAct && !game.last?.final
  const newKey = game.hand.map(card => card.id).join(',') + ':' + canPlay
  if (handRenderKey !== newKey) {
    el('hand').replaceChildren(...game.hand.map(card => cardElement(card, !canPlay)))
    handRenderKey = newKey
  }
  for (const card of el('hand').children) card.setAttribute('aria-pressed', selected.has(card.dataset.card))
  el('accuse').disabled = !canAct || !game.last
  el('play').disabled = !canPlay || selected.size === 0
  el('play').hidden = Boolean(game.last?.final && game.turn === role)
  el('play').textContent = selected.size ? selected.size + '장 내기' : '카드 내기'
  el('accept').hidden = !(game.last?.final && canAct)
  el('selection').textContent = game.phase !== 'playing' ? '' : game.turn !== role
    ? '상대가 고르는 중'
    : game.last?.final ? '상대의 마지막 카드예요.' : '1~3장 선택 · 조커는 항상 유효'
}

function renderStatus(game, role) {
  const mine = game.turn === role
  el('status').hidden = game.phase !== 'playing'
  el('turn-title').textContent = mine ? '내 차례' : '상대 차례'
  const last = game.last
  el('turn-detail').textContent = last
    ? (last.role === role ? '내가 ' : '상대가 ') + ranks[game.rank] + ' ' + last.count + '장을 선언했어요.'
    : '카드를 골라 내면서 시작하세요.'
}

function syncScene(game) {
  const {last, verdict, phase, rank} = game
  const reveal = phase !== 'playing' && verdict?.ranks.length
  const key = [game.match, game.round, last?.role, last?.count, game.counts.host, game.counts.guest, Boolean(reveal)].join('/')
  if (key === cardKey) return
  cardKey = key
  scene?.setCards({count: last?.count || 0, rank: reveal ? verdict.ranks : rank, revealed: Boolean(reveal), actor: last?.role, id: key})
  if (last && phase === 'playing') sound('card')
}

function drawLights(active, hit, used) {
  const lights = Array.from({length: 6}, (_, index) => {
    const light = document.createElement('i')
    if (index + 1 < used) light.className = 'used'
    if (index + 1 === active) light.className = hit ? 'hit' : 'on'
    return light
  })
  el('lights').replaceChildren(...lights)
}

function renderVerdict(game, role) {
  const {phase, verdict, winner} = game
  const key = [game.match, game.round, phase].join('/')
  const rematch = el('rematch')
  rematch.disabled = busy
  if (stageKey === key) return
  stageKey = key
  clearInterval(resultTimer)
  el('verdict').hidden = phase === 'playing'
  rematch.hidden = phase !== 'ended' || role !== 'host'
  if (phase === 'playing') {
    scene?.pulse({stage: 'reset', hit: false, step: 0})
    return
  }

  const risk = verdict.target === role ? '내가' : state.players[verdict.target] + ' 님이'
  el('verdict-kind').textContent = phase === 'ended' ? '게임 종료' : verdict.reason === 'accepted' ? '마지막 패 인정' : verdict.truth ? '전부 진짜' : '거짓말 적발'
  el('revealed').replaceChildren(...verdict.ranks.map(rank => {
    const tag = document.createElement('span')
    tag.textContent = rank === 'W' ? '✦' : rank
    tag.title = ranks[rank]
    return tag
  }))

  if (phase === 'reveal') {
    el('verdict-title').textContent = risk + ' 룰렛 판정'
    el('verdict-detail').textContent = '여섯 칸 중 어느 칸에서 멈출까?'
    scene?.pulse({stage: 'rolling', hit: false, step: 0, target: verdict.target})
    let step = 1
    drawLights(step, false, game.used[verdict.target] + 1)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resultTimer = setInterval(() => {
        drawLights(step, false, game.used[verdict.target] + 1)
        step = step % 6 + 1
      }, 100)
    }
    sound('reveal')
    return
  }

  const hit = verdict.hit
  drawLights(verdict.step, hit, verdict.step)
  scene?.pulse({stage: 'result', hit, step: verdict.step, target: verdict.target})
  if (phase === 'result') {
    el('verdict-title').textContent = hit ? '위험 칸' : '안전 칸'
    el('verdict-detail').textContent = hit
      ? risk + ' 위험 칸에 걸렸어요.'
      : risk + ' 안전 칸을 통과했어요. 새 라운드를 시작해요.'
    sound(hit ? 'end' : 'safe')
  } else {
    el('verdict-title').textContent = winner === role ? '승리!' : '패배'
    el('verdict-detail').textContent = role === 'host' ? '친구와 한 판 더?' : '방장이 재대결을 시작할 수 있어요.'
  }
}

function renderGame() {
  const {game, players, role} = state
  const rival = other(role)
  for (const id of selected) {
    if (game.turn !== role || game.phase !== 'playing' || !game.hand.some(card => card.id === id)) selected.delete(id)
  }
  el('lobby').hidden = true
  el('game').hidden = false
  el('camera').hidden = !scene
  document.body.dataset.view = 'game'
  scene?.setView(role)
  scene?.setSpectator(wide)
  el('rival-name').textContent = players[rival]
  el('my-name').textContent = players[role]
  el('rival-record').textContent = game.counts[rival] + '장 · ' + game.score[rival] + '승'
  el('my-record').textContent = game.counts[role] + '장 · ' + game.score[role] + '승'
  el('round').textContent = '라운드 ' + game.round
  el('table-rank').textContent = ranks[game.rank] + ' 테이블'
  renderStatus(game, role)
  updateControls()
  syncScene(game)
  renderVerdict(game, role)
}

function render() {
  if (state?.game) renderGame()
  else renderLobby()
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

el('entry-form').addEventListener('submit', async event => {
  event.preventDefault()
  if (busy || badBridge || (!hostKey && !invitation)) return
  busy = true
  el('panel-error').hidden = true
  render()
  try {
    const name = el('name').value
    const tentativeKey = storageKey + ':pending'
    const pending = localStorage.getItem(tentativeKey) || randomToken()
    if (invitation) localStorage.setItem(tentativeKey, pending)
    const result = invitation
      ? await api('/api/join', {invite: invitation, name, token: pending}, '')
      : await api('/api/rooms', {key: hostKey, name}, '')
    token = result.token
    localStorage.setItem(storageKey, token)
    localStorage.removeItem(tentativeKey)
    commit(result.state)
  } catch (error) {
    el('panel-error').textContent = error.status ? error.message : '서버에 닿지 못했어요. 다시 시도해 주세요.'
    el('panel-error').hidden = false
  } finally {
    busy = false
    render()
  }
})

async function copyInvite() {
  const link = inviteLink()
  try {
    if (!navigator.clipboard) throw new Error('clipboard unavailable')
    await navigator.clipboard.writeText(link)
    showNotice('친구 초대 링크를 복사했어요.')
  } catch {
    const fallback = el('invite-url')
    fallback.hidden = false
    fallback.value = link
    fallback.focus()
    fallback.select()
    showNotice('선택된 링크를 복사해 친구에게 보내세요.')
  }
}

async function action(kind, extras = {}) {
  if (busy || !state) return
  busy = true
  render()
  try {
    const next = await api('/api/action', {kind, revision: state.revision, ...extras})
    if (kind === 'play') selected.clear()
    commit(next)
  } catch (error) {
    showNotice(error.status ? error.message : '연결을 확인한 뒤 다시 시도해 주세요.')
  } finally {
    busy = false
    render()
  }
}

function toggleCard(card) {
  if (!card || card.disabled) return
  const id = card.dataset.card
  if (selected.has(id)) selected.delete(id)
  else if (selected.size < 3) selected.add(id)
  else return showNotice('한 번에 3장까지 낼 수 있어요.')
  updateControls()
}

el('hand').addEventListener('click', event => toggleCard(event.target.closest('button[data-card]')))
el('invite').addEventListener('click', copyInvite)
el('start').addEventListener('click', () => action('start'))
el('rematch').addEventListener('click', () => action('start'))
el('accuse').addEventListener('click', () => action('challenge'))
el('accept').addEventListener('click', () => action('accept'))
el('play').addEventListener('click', () => action('play', {cards: Array.from(selected)}))
el('help').addEventListener('click', () => el('rules').showModal())
el('camera').addEventListener('click', () => {
  wide = !wide
  el('camera').setAttribute('aria-pressed', wide)
  el('camera').textContent = wide ? '맞은편 보기' : '테이블 보기'
  scene?.setSpectator(wide)
})
el('sound').addEventListener('click', async () => {
  try {
    audio ||= new AudioContext()
    await audio.resume()
    soundEnabled = !soundEnabled
    el('sound').setAttribute('aria-pressed', soundEnabled)
    el('sound').textContent = soundEnabled ? '소리 켬' : '소리 끔'
    sound('toggle')
  } catch { showNotice('이 브라우저에서 소리를 켤 수 없어요.') }
})
document.addEventListener('keydown', event => {
  if (!state?.game || el('rules').open || event.repeat || event.metaKey || event.ctrlKey || event.altKey || /^(BUTTON|INPUT|TEXTAREA)$/.test(event.target.tagName)) return
  if (/^[1-6]$/.test(event.key)) toggleCard(el('hand').children[Number(event.key) - 1])
  if (event.key === 'Enter' && !el('play').disabled) el('play').click()
  if (event.key.toLowerCase() === 'l' && !el('accuse').disabled) el('accuse').click()
})

async function poll() {
  if (token) {
    try {
      commit(await api('/api/state'))
    } catch (error) {
      setConnection(false)
      if (error.status === 401) {
        token = ''
        localStorage.removeItem(storageKey)
        state = null
        loadedPortraits = false
        selected.clear()
        render()
        showNotice(error.message)
      }
    }
  }
  setTimeout(poll, document.hidden ? 1800 : 390)
}

render()
void poll()
