import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {Resolver, resolve4} from 'node:dns'
import {access, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {request} from 'node:https'
import {fileURLToPath} from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const runtime = new URL('../.runtime/', import.meta.url)
const bundledTunnel = fileURLToPath(new URL('cloudflared', runtime))
const port = Number(process.env.LAST_TABLE_PORT || 4280)
const addressFile = new URL(port === 4280 ? 'public-url' : 'public-url-' + port, runtime)
const local = 'http://127.0.0.1:' + port
const pagesUrl = process.env.LAST_TABLE_PAGES_URL || 'https://yiseowon.github.io/last-table/'
const hostKey = process.env.LAST_TABLE_KEY || randomBytes(32).toString('base64url')
await mkdir(runtime, {recursive: true, mode: 0o700})

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: root,
  env: {...process.env, LAST_TABLE_KEY: hostKey, LAST_TABLE_PAGES_URL: pagesUrl},
  stdio: ['ignore', 'pipe', 'inherit'],
})
let tunnel
let stopping = false
let publishedOrigin
const edgeDns = new Resolver({timeout: 1500, tries: 1})
edgeDns.setServers(['1.1.1.1'])

function resolveTunnel(hostname, done) {
  resolve4(hostname, (error, addresses) => {
    // The local resolver can retain a negative answer while a new tunnel propagates.
    if (error?.code === 'ENOTFOUND' || error?.code === 'ENODATA') return edgeDns.resolve4(hostname, done)
    done(error, addresses)
  })
}

function checkTunnel(origin) {
  return new Promise((resolve, reject) => {
    const probe = request(origin, {
      method: 'HEAD',
      family: 4,
      signal: AbortSignal.timeout(4000),
      lookup: (hostname, options, done) => {
        resolveTunnel(hostname, (error, addresses) => {
          if (error) return done(error)
          if (options.all) return done(null, addresses.map(address => ({address, family: 4})))
          done(null, addresses[0], 4)
        })
      },
    }, response => {
      response.resume()
      resolve(response)
    })
    probe.on('error', reject)
    probe.end()
  })
}

async function clearPublishedOrigin() {
  if (!publishedOrigin) return
  const address = await readFile(addressFile, 'utf8').catch(() => '')
  if (address.trim() === publishedOrigin) await rm(addressFile, {force: true})
}

async function stop(status = 0) {
  if (stopping) return
  stopping = true
  server.kill()
  tunnel?.kill()
  await clearPublishedOrigin()
  process.exitCode = status
}

process.once('SIGINT', () => void stop())
process.once('SIGTERM', () => void stop())
server.once('error', error => { console.error(error.message); void stop(1) })
server.once('exit', code => void stop(code ?? 1))

let started = false
server.stdout.on('data', async chunk => {
  process.stdout.write(chunk)
  if (started || stopping) return
  started = true
  await rm(addressFile, {force: true})
  const binary = process.env.CLOUDFLARED || await access(bundledTunnel).then(() => bundledTunnel, () => 'cloudflared')
  if (stopping) return
  tunnel = spawn(binary, ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', local], {cwd: root, stdio: ['ignore', 'ignore', 'pipe']})
  let tail = ''
  let origin
  tunnel.stderr.on('data', async chunk => {
    tail = (tail + chunk).slice(-8000)
    const match = tail.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s)/)
    if (origin || !match) return
    origin = match[0]
    console.log('인터넷 연결 확인 중', origin)
    let lastError
    for (let attempt = 0; attempt < 45 && !stopping && tunnel.exitCode === null; attempt++) {
      try {
        const response = await checkTunnel(origin)
        if (response.statusCode === 200 && response.headers['content-type']?.startsWith('text/html') && !stopping && tunnel.exitCode === null) {
          await writeFile(addressFile, origin + '\n', {mode: 0o600})
          publishedOrigin = origin
          if (stopping || tunnel.exitCode !== null) return clearPublishedOrigin()
          console.log('인터넷 초대 링크 준비됨. 방을 만들고 게임에서 초대 링크를 복사하세요.')
          const pagesHost = new URL(pagesUrl)
          pagesHost.hash = new URLSearchParams({host: hostKey, server: origin}).toString()
          console.log(pagesHost.href)
          return
        }
        lastError = 'HTTP ' + response.statusCode
      } catch (error) {
        lastError = error.cause?.code || error.name
      }
      await new Promise(resolve => setTimeout(resolve, 1200))
    }
    if (!stopping && tunnel.exitCode === null) console.error('인터넷 연결을 확인하지 못했어요. 로컬 주소로는 계속 플레이할 수 있어요.', lastError)
  })
  tunnel.once('error', error => console.error('인터넷 연결을 시작하지 못했어요. ' + error.message))
  tunnel.once('exit', async code => {
    await clearPublishedOrigin()
    if (!stopping) console.error('인터넷 연결 종료', code, tail.slice(-1000))
  })
})
