import {createServer as httpServer} from 'node:http'
import {randomBytes, randomInt, timingSafeEqual} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {newTable, playCards, challenge, settle, finish, publicState} from './table.mjs'

const makeToken = () => randomBytes(32).toString('base64url')
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/
const staticFiles = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['public/style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/scene.js', ['public/scene.js', 'text/javascript; charset=utf-8']],
  ['/vendor/three.module.js', ['node_modules/three/build/three.module.js', 'text/javascript; charset=utf-8']],
  ['/vendor/three.core.js', ['node_modules/three/build/three.core.js', 'text/javascript; charset=utf-8']],
])
const roomTTL = 12 * 60 * 60 * 1000

function validKey(expected, candidate) {
  if (typeof candidate !== 'string') return false
  const value = Buffer.from(candidate)
  return value.length === expected.length && timingSafeEqual(value, expected)
}

async function requestBody(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw Object.assign(new Error('JSON 요청이 필요해요.'), {status: 415})
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 4096) throw Object.assign(new Error('요청이 너무 커요.'), {status: 413})
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (body && !Array.isArray(body) && typeof body === 'object') return body
  } catch {}
  throw Object.assign(new Error('요청을 읽을 수 없어요.'), {status: 400})
}

function send(res, status, data) {
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'})
  res.end(JSON.stringify(data))
}

const readLocal = file => readFile(new URL(file, import.meta.url))
const prettyName = (name, fallback) =>
  typeof name === 'string' ? Array.from(name.trim().replace(/\s+/g, ' ')).slice(0, 18).join('') || fallback : fallback

async function shareOrigin(port) {
  try {
    const file = port === 4280 ? '.runtime/public-url' : '.runtime/public-url-' + port
    const value = (await readLocal(file)).toString().trim()
    const url = new URL(value)
    if (url.protocol === 'https:' && /^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname) && url.origin === value) return value
  } catch {}
  return null
}

export async function createServer({hostKey = makeToken(), draw = randomInt, delays = [2150, 2200], pagesUrl = null} = {}) {
  const pagesOrigin = pagesUrl ? new URL(pagesUrl).origin : null
  const inviteRooms = new Map()
  const sessions = new Map()
  const key = Buffer.from(hostKey)
  const photos = new Map()
  for (const role of ['host', 'guest']) {
    for (const ext of ['json', 'jpg']) {
      const name = role + '.' + ext
      try { photos.set(name, await readLocal('private/' + name)) } catch {}
    }
  }
  const timers = new Set()
  const wait = (fn, duration) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      fn()
    }, duration)
    timers.add(timer)
  }

  function expireRooms() {
    const now = Date.now()
    for (const [invite, room] of inviteRooms) {
      if (now - room.updated < roomTTL) continue
      inviteRooms.delete(invite)
      sessions.delete(room.seats.host.token)
      if (room.seats.guest) sessions.delete(room.seats.guest.token)
    }
  }

  async function snapshot(room, role) {
    const origin = role === 'host' ? await shareOrigin(server.address()?.port) : null
    return {
      role,
      revision: room.revision,
      players: {host: room.seats.host.name, guest: room.seats.guest?.name ?? null},
      game: room.game ? publicState(room.game, role) : null,
      customFaces: photos.size === 4,
      ...(role === 'host' ? {invite: room.invite, shareOrigin: origin, pagesUrl} : {}),
    }
  }

  const server = httpServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")
    try {
      const path = new URL(req.url, 'http://localhost').pathname
      if (path.startsWith('/api/')) {
        res.setHeader('Vary', 'Origin')
        const fromPages = pagesOrigin && req.headers.origin === pagesOrigin
        if (fromPages) res.setHeader('Access-Control-Allow-Origin', pagesOrigin)
        if (req.method === 'OPTIONS') {
          if (!fromPages) return send(res, 403, {error: '허용된 게임 주소에서만 연결할 수 있어요.'})
          res.writeHead(204, {
            'Access-Control-Allow-Methods': 'GET, POST',
            'Access-Control-Allow-Headers': 'Authorization, Content-Type',
            'Access-Control-Max-Age': '600',
          })
          return res.end()
        }
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && staticFiles.has(path)) {
        const [file, mime] = staticFiles.get(path)
        const content = await readLocal(file)
        res.writeHead(200, {'Content-Type': mime})
        return res.end(req.method === 'HEAD' ? undefined : content)
      }
      if (req.method === 'POST' && path === '/api/rooms') {
        const body = await requestBody(req)
        if (!validKey(key, body.key)) return send(res, 403, {error: '방장 링크로 열어 주세요.'})
        expireRooms()
        if (inviteRooms.size >= 16) return send(res, 429, {error: '열린 방이 너무 많아요.'})
        const invite = makeToken()
        const token = makeToken()
        const room = {invite, seats: {host: {name: prettyName(body.name, '방장'), token}, guest: null}, revision: 0, updated: Date.now(), game: null}
        inviteRooms.set(invite, room)
        sessions.set(token, {room, role: 'host'})
        return send(res, 201, {token, state: await snapshot(room, 'host')})
      }
      if (req.method === 'POST' && path === '/api/join') {
        const body = await requestBody(req)
        expireRooms()
        const room = inviteRooms.get(body.invite)
        if (!room) return send(res, 404, {error: '초대 링크가 만료됐거나 잘못됐어요.'})
        if (typeof body.token !== 'string' || !tokenPattern.test(body.token)) return send(res, 400, {error: '참가 정보를 다시 만들어 주세요.'})
        if (room.seats.guest) {
          if (room.seats.guest.token !== body.token) return send(res, 409, {error: '이미 친구가 이 방에 들어왔어요.'})
        } else {
          if (sessions.has(body.token)) return send(res, 409, {error: '기존 참가 정보가 있어요.'})
          room.seats.guest = {name: prettyName(body.name, '게스트'), token: body.token}
          sessions.set(body.token, {room, role: 'guest'})
          room.updated = Date.now()
          room.revision++
        }
        return send(res, 200, {token: body.token, state: await snapshot(room, 'guest')})
      }

      const session = sessions.get(req.headers.authorization?.slice(7))
      if (!path.startsWith('/api/')) return send(res, 404, {error: '페이지가 없어요.'})
      if (!session || !req.headers.authorization.startsWith('Bearer ') || Date.now() - session.room.updated >= roomTTL) {
        return send(res, 401, {error: '방 연결이 끝났어요. 초대 링크로 다시 들어와 주세요.'})
      }
      const {room, role} = session
      if (req.method === 'GET' && path === '/api/state') return send(res, 200, await snapshot(room, role))
      if (req.method === 'GET' && path.startsWith('/api/portrait/')) {
        const name = path.slice('/api/portrait/'.length)
        const content = photos.get(name)
        if (!content) return send(res, 404, {error: '얼굴 모델을 불러올 수 없어요.'})
        res.writeHead(200, {'Content-Type': name.endsWith('.jpg') ? 'image/jpeg' : 'application/json'})
        return res.end(content)
      }
      if (req.method !== 'POST' || path !== '/api/action') return send(res, 404, {error: '요청을 찾을 수 없어요.'})
      const body = await requestBody(req)
      if (body.revision !== room.revision) return send(res, 409, {error: '상태가 바뀌었어요. 다시 시도해 주세요.'})
      try {
        if (body.kind === 'start') {
          if (role !== 'host' || !room.seats.guest || (room.game && room.game.phase !== 'ended')) throw new Error('친구와 입장한 방장만 시작할 수 있어요.')
          room.game = newTable(draw, room.game)
        } else if (room.game && body.kind === 'play') {
          playCards(room.game, role, body.cards)
        } else if (room.game && (body.kind === 'challenge' || body.kind === 'accept')) {
          challenge(room.game, role, body.kind === 'accept')
          wait(() => {
            settle(room.game)
            room.revision++
            wait(() => {
              finish(room.game, draw)
              room.revision++
            }, delays[1])
          }, delays[0])
        } else {
          throw new Error('지금은 그 행동을 할 수 없어요.')
        }
      } catch (error) {
        return send(res, 409, {error: error.message})
      }
      room.updated = Date.now()
      room.revision++
      return send(res, 200, await snapshot(room, role))
    } catch (error) {
      if (!res.headersSent) return send(res, error.status || (error.code === 'ENOENT' ? 404 : 500), {error: error.status ? error.message : '요청을 처리하지 못했어요.'})
      res.end()
    }
  })
  server.on('close', () => {
    for (const timer of timers) clearTimeout(timer)
  })
  return server
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const hostKey = process.env.LAST_TABLE_KEY || makeToken()
  const port = Number(process.env.LAST_TABLE_PORT || 4280)
  const server = await createServer({hostKey, pagesUrl: process.env.LAST_TABLE_PAGES_URL || null})
  server.listen(port, process.env.LAST_TABLE_BIND || '127.0.0.1', () => {
    console.log('방장용 링크 (친구에게는 게임 안의 초대 링크를 보내세요)')
    console.log('http://127.0.0.1:' + server.address().port + '/#host=' + hostKey)
  })
}
