import http from 'node:http'
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import crypto from 'node:crypto'
import { gatewayRpc, gatewayConfigured } from './hermes-gateway.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const home = process.env.HERMES_HOME || (process.platform === 'win32' ? path.join(os.homedir(), 'AppData', 'Local', 'hermes') : path.join(os.homedir(), '.hermes'))
const dataDir = process.env.OFFICE_DATA_DIR || path.join(root, 'data')
const bin = process.env.HERMES_BIN || (process.platform === 'win32' ? path.join(home, 'bin', 'hermes.exe') : 'hermes')
const workspacePython = path.join(root, '.python', 'cpython-3.11.16-windows-x86_64-none', 'python.exe')
const python = process.env.HERMES_PYTHON || (existsSync(workspacePython) ? workspacePython : '')
const host = process.env.OFFICE_HOST || '127.0.0.1'
const port = Number(process.env.OFFICE_PORT || 8787)
const token = process.env.OFFICE_TOKEN || ''
const apiUrl = (process.env.HERMES_API_URL || '').replace(/\/$/, '')
const apiKey = process.env.HERMES_API_KEY || ''
const running = new Map()
const bodyLimit = 64 * 1024
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !token) throw new Error('OFFICE_TOKEN is required when OFFICE_HOST is not loopback')

async function jsonFile(name, fallback) { try { return JSON.parse(await readFile(path.join(dataDir, name), 'utf8')) } catch { return fallback } }
async function saveJson(name, value) { await mkdir(dataDir, { recursive: true }); await writeFile(path.join(dataDir, name), JSON.stringify(value, null, 2)) }
function send(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)) }
function safeProfile(value) { return /^(default|[a-zA-Z0-9][a-zA-Z0-9_-]{0,63})$/.test(value) }
function textField(raw, field) { return new RegExp(`^${field}:[ \\t]*(.*)$`, 'm').exec(raw)?.[1]?.replace(/^['"]|['"]$/g, '').trim() || '' }
async function profiles() {
  const custom = await jsonFile('people.json', {})
  const names = ['default', ...(await readdir(path.join(home, 'profiles'), { withFileTypes: true }).catch(() => [])).filter(x => x.isDirectory() && x.name !== '.deleted').map(x => x.name)]
  return Promise.all(names.filter(safeProfile).map(async (id, index) => {
    const folder = id === 'default' ? home : path.join(home, 'profiles', id)
    const profile = await readFile(path.join(folder, 'profile.yaml'), 'utf8').catch(() => '')
    const config = await readFile(path.join(folder, 'config.yaml'), 'utf8').catch(() => '')
    const state = await jsonFileFrom(path.join(folder, 'gateway_state.json'), null)
    const activity = running.get(id)
    return { id, name: custom[id]?.name || (id === 'default' ? 'Hermes' : id.replace(/[-_]/g, ' ').replace(/\b\w/g, x => x.toUpperCase())), role: custom[id]?.role || textField(profile, 'description') || 'AI employee', model: textField(config, 'model') || /^model:\s*\n[ \t]+default:[ \t]*(.+)$/m.exec(config)?.[1]?.trim() || null, appearance: custom[id]?.appearance ?? index % 4, desk: Number.isInteger(custom[id]?.desk) ? custom[id].desk : index, status: activity ? activity.status : state?.gateway_state === 'stopped' ? 'offline' : 'unknown', task: activity?.task || null, skills: (await readdir(path.join(folder, 'skills'), { withFileTypes: true }).catch(() => [])).filter(x => x.isDirectory()).map(x => x.name).slice(0, 30) }
  }))
}
async function jsonFileFrom(file, fallback) { try { return JSON.parse(await readFile(file, 'utf8')) } catch { return fallback } }
function cli(args, { timeout = 180000, onStdout, signal } = {}) {
  return new Promise((resolve, reject) => {
    const command = python || bin
    const argv = python ? ['-m', 'hermes_cli.main', ...args] : args
    const source = process.env.HERMES_SOURCE || path.join(home, 'hermes-agent')
    const packages = process.env.HERMES_PACKAGES || path.join(source, 'venv', 'Lib', 'site-packages')
    const env = { ...process.env, HERMES_HOME: home, ...(python ? { PYTHONPATH: [source, packages, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter) } : {}) }
    const child = spawn(command, argv, { windowsHide: true, shell: false, env })
    let stdout = '', stderr = '', finished = false
    const timer = setTimeout(() => { child.kill(); reject(new Error('Hermes did not finish within the configured timeout')) }, timeout)
    child.stdout.on('data', b => { const s = b.toString(); stdout += s; onStdout?.(s) })
    child.stderr.on('data', b => { stderr += b.toString() })
    child.on('error', err => { if (!finished) { finished = true; clearTimeout(timer); reject(err) } })
    child.on('close', code => { if (finished) return; finished = true; clearTimeout(timer); code === 0 ? resolve({ stdout, stderr }) : reject(new Error((stderr || stdout || `Hermes exited ${code}`).slice(-600))) })
    signal?.addEventListener('abort', () => child.kill(), { once: true })
  })
}
function cleanReply(value) { return value.split('\n').filter(line => !/^(session_id:|↻|Warning: Unknown toolsets:|⚠)/.test(line.trim())).join('\n').trim() }
async function apiKeyFor(profile = 'default') {
  if (profile === 'default' && apiKey) return apiKey
  const folder = profile === 'default' ? home : path.join(home, 'profiles', profile)
  const env = await readFile(path.join(folder, '.env'), 'utf8').catch(() => '')
  const key = /^API_SERVER_KEY[ \t]*=[ \t]*(.+)$/m.exec(env)?.[1]?.trim().replace(/^['"]|['"]$/g, '')
  if (!key) throw new Error(`Hermes API key is unavailable for profile ${profile}`)
  return key
}
async function api(pathname, init = {}, profile = 'default') {
  const key = await apiKeyFor(profile)
  const r = await fetch(`${apiUrl}${pathname}`, { ...init, headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json', ...init.headers } })
  if (!r.ok) throw new Error(`Hermes API ${r.status}: ${(await r.text()).slice(0, 400)}`)
  return r
}
function prefix(profile) { return profile === 'default' ? '' : `/p/${encodeURIComponent(profile)}` }
async function sessionFor(profile) { return (await jsonFile('sessions.json', {}))[profile] || null }
async function storeSession(profile, id) { const index = await jsonFile('sessions.json', {}); index[profile] = id; await saveJson('sessions.json', index) }
async function activeMeeting() { return jsonFile('meeting.json', null) }
async function meetingCapability() {
  if (!gatewayConfigured()) return { meetings: false, meetingReason: 'Configure HERMES_GATEWAY_URL and HERMES_GATEWAY_TOKEN for the authenticated Hermes /api/ws gateway.' }
  try { const result = await gatewayRpc('groups.capabilities'); return { meetings: !!result.driver, meetingReason: result.driver ? '' : 'The Hermes Group Chat driver is not running.' } }
  catch (error) { return { meetings: false, meetingReason: error.message } }
}
async function apiDiagnostics() {
  if (!apiUrl) return { transport: 'cli', profiles: [], note: 'API routing checks require HERMES_API_URL' }
  const checks = await Promise.all((await profiles()).map(async profile => {
    try {
      await api(`${prefix(profile.id)}/api/sessions?limit=1`, {}, profile.id)
      return { id: profile.id, ok: true }
    } catch (error) { return { id: profile.id, ok: false, error: error.message } }
  }))
  return { transport: 'api', profiles: checks }
}
async function recentActivity() {
  if (!apiUrl) return { available: false, profiles: [], note: 'Recent cross-channel sessions require the Hermes API' }
  const index = await jsonFile('sessions.json', {})
  const checks = await Promise.all((await profiles()).map(async profile => {
    try {
      const doc = await (await api(`${prefix(profile.id)}/api/sessions?limit=10`, {}, profile.id)).json()
      const row = (doc.data || []).find(s => s.message_count > 0 && s.id !== index[profile.id])
      return { id: profile.id, source: row?.source || null, lastActive: row?.last_active || null }
    } catch { return { id: profile.id, source: null, lastActive: null } }
  }))
  return { available: true, profiles: checks, note: 'Last completed or persisted session activity; this does not indicate a live run.' }
}
function meetingEvents(events) { return events.filter(e => ['message.user', 'message.member', 'turn.failed', 'turn.deferred'].includes(e.kind)).map(e => ({ seq: e.seq, kind: e.kind, profile: e.actor?.profile || null, name: e.actor?.display_name || e.actor?.id || '', text: e.payload?.text || e.payload?.error || e.payload?.reason || '', ts: e.created_at })) }
function meetingId(url) { return /^\/api\/meetings\/[A-Za-z0-9_-]+(?:\/messages|\/events)?$/.test(url.pathname) ? url.pathname.split('/')[3] : null }
async function history(profile) {
  const id = await sessionFor(profile)
  if (!id) return { sessionId: null, messages: [] }
  if (apiUrl) {
    const doc = await (await api(`${prefix(profile)}/api/sessions/${encodeURIComponent(id)}/messages`, {}, profile)).json()
    const rows = doc.data || doc.messages || []
    return { sessionId: id, messages: rows.map(m => ({ role: m.role, content: typeof m.content === 'string' ? m.content : '', ts: m.timestamp || m.created_at })).filter(m => ['user', 'assistant'].includes(m.role) && m.content) }
  }
  const output = await cli(['-p', profile, 'sessions', 'export', '--format', 'jsonl', '--session-id', id, '-'], { timeout: 60000 })
  const raw = output.stdout.slice(output.stdout.indexOf('{'))
  const doc = JSON.parse(raw)
  return { sessionId: id, messages: (doc.messages || []).filter(m => ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.trim()).map(m => ({ role: m.role, content: m.content, ts: m.timestamp })) }
}
async function chat(profile, message, signal, progress) {
  let id = await sessionFor(profile)
  running.set(profile, { status: 'working', task: message.slice(0, 90) })
  try {
    if (apiUrl) {
      if (!id) {
        const created = await (await api(`${prefix(profile)}/api/sessions`, { method: 'POST', body: JSON.stringify({ source: 'hermes_office' }) }, profile)).json()
        id = created.session?.id
        if (!id) throw new Error('Hermes did not return a session id')
        await storeSession(profile, id)
      }
      const response = await api(`${prefix(profile)}/api/sessions/${encodeURIComponent(id)}/chat/stream`, { method: 'POST', body: JSON.stringify({ message }), signal }, profile)
      let result = '', buffer = ''
      for await (const chunk of response.body) {
        buffer += Buffer.from(chunk).toString()
        const parts = buffer.split('\n\n'); buffer = parts.pop() || ''
        for (const part of parts) {
          const name = part.split('\n').find(x => x.startsWith('event:'))?.slice(6).trim()
          const line = part.split('\n').find(x => x.startsWith('data:'))
          if (!line) continue
          const obj = JSON.parse(line.slice(5).trim())
          if (name === 'error' || name === 'run.failed') throw new Error(obj.message || obj.error || 'Hermes run failed')
          const delta = name === 'assistant.delta' ? obj.delta : name === 'assistant.completed' && !result ? obj.content : ''
          if (typeof delta === 'string' && delta) { result += delta; progress(delta) }
        }
      }
      return { reply: result, sessionId: id }
    }
    const args = ['-p', profile, 'chat', ...(id ? ['--resume', id] : []), '-q', message, '-Q']
    const { stdout, stderr } = await cli(args, { signal })
    const found = /session_id:\s*([A-Za-z0-9_]+)/.exec(stderr)?.[1] || /session_id:\s*([A-Za-z0-9_]+)/.exec(stdout)?.[1]
    if (found) { id = found; await storeSession(profile, id) }
    if (!id) throw new Error('Hermes answered without a session id; conversation was not saved in the office index')
    const reply = cleanReply(stdout)
    progress(reply)
    return { reply, sessionId: id }
  } finally { running.delete(profile) }
}
async function body(req) { let text = ''; for await (const chunk of req) { text += chunk; if (text.length > bodyLimit) throw new Error('Request too large') }; return text ? JSON.parse(text) : {} }
function authenticated(req) { if (!token) return true; const supplied = req.headers.authorization?.replace(/^Bearer /, '') || ''; const a = Buffer.from(supplied), b = Buffer.from(token); return a.length === b.length && crypto.timingSafeEqual(a, b) }
function originAllowed(req) { const origin = req.headers.origin; if (!origin) return true; try { const u = new URL(origin); return u.host === req.headers.host || (process.env.OFFICE_ORIGIN || '').split(',').includes(origin) } catch { return false } }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.png': 'image/png', '.svg': 'image/svg+xml' }
let lastProbe = { at: 0, ok: false, message: '' }
async function probe() {
  if (Date.now() - lastProbe.at < 10000) return lastProbe
  try {
    if (apiUrl) await api('/health')
    else await cli(['--version'], { timeout: 10000 })
    lastProbe = { at: Date.now(), ok: true, message: '' }
  } catch (e) { lastProbe = { at: Date.now(), ok: false, message: e.message } }
  return lastProbe
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost')
  try {
    if (url.pathname.startsWith('/api/')) {
      if (!authenticated(req)) return send(res, 401, { error: 'Authentication required' })
      if (!originAllowed(req)) return send(res, 403, { error: 'Origin not allowed' })
      if (req.method === 'GET' && url.pathname === '/api/health') { const p = await probe(); return send(res, p.ok ? 200 : 503, { ok: p.ok, error: p.message, transport: apiUrl ? 'api' : 'cli', apiConfigured: !!apiUrl }) }
      if (req.method === 'GET' && url.pathname === '/api/employees') return send(res, 200, { employees: await profiles() })
      if (req.method === 'GET' && url.pathname === '/api/diagnostics') return send(res, 200, await apiDiagnostics())
      if (req.method === 'GET' && url.pathname === '/api/activity') return send(res, 200, await recentActivity())
      if (req.method === 'GET' && url.pathname === '/api/meetings') return send(res, 200, { meeting: await activeMeeting() })
      if (req.method === 'POST' && url.pathname === '/api/meetings') {
        const capability = await meetingCapability(); if (!capability.meetings) return send(res, 503, { error: capability.meetingReason })
        if (await activeMeeting()) return send(res, 409, { error: 'An office meeting is already active' })
        const input = await body(req); const valid = new Set((await profiles()).map(p => p.id))
        const members = Array.isArray(input.members) ? input.members : []
        if (members.length < 2 || members.length > 6 || new Set(members).size !== members.length || members.some(id => !safeProfile(id) || !valid.has(id))) return send(res, 400, { error: 'Select 2–6 distinct Hermes employees' })
        if (typeof input.topic !== 'string' || !input.topic.trim() || input.topic.length > 10000) return send(res, 400, { error: 'Enter a meeting topic (up to 10,000 characters)' })
        const roster = await profiles(); const roomId = `office_${crypto.randomBytes(12).toString('hex')}`
        const name = input.topic.trim().slice(0, 80)
        await gatewayRpc('groups.create', { room_id: roomId, name, members: members.map(id => ({ member_id: id, profile: id, handle: id, display_name: roster.find(p => p.id === id)?.name || id })) })
        const meeting = { id: roomId, name, members, startedAt: Date.now() }
        await saveJson('meeting.json', meeting)
        await gatewayRpc('groups.send', { room_id: roomId, event_id: crypto.randomUUID(), payload: { text: input.topic.trim(), thread_id: roomId } })
        return send(res, 201, { meeting })
      }
      const roomId = meetingId(url)
      if (roomId) {
        const meeting = await activeMeeting(); if (!meeting || meeting.id !== roomId) return send(res, 404, { error: 'Office meeting not found' })
        if (req.method === 'GET' && url.pathname.endsWith('/events')) {
          const since = Math.max(0, Math.floor(Number(url.searchParams.get('since') || 0)))
          if (!Number.isFinite(since)) return send(res, 400, { error: 'Invalid event cursor' })
          const result = await gatewayRpc('groups.log', { room_id: roomId, since_seq: since, limit: 100 })
          return send(res, 200, { events: meetingEvents(result.events || []), cursor: result.cursor || since, hasMore: !!result.has_more })
        }
        if (req.method === 'POST' && url.pathname.endsWith('/messages')) {
          const input = await body(req); if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 10000) return send(res, 400, { error: 'Message must be 1–10,000 characters' })
          await gatewayRpc('groups.send', { room_id: roomId, event_id: crypto.randomUUID(), payload: { text: input.text.trim(), thread_id: roomId } })
          return send(res, 202, { accepted: true })
        }
        if (req.method === 'DELETE' && url.pathname === `/api/meetings/${roomId}`) {
          await gatewayRpc('groups.disband', { room_id: roomId })
          await saveJson('meeting.json', null)
          return send(res, 200, { ended: true })
        }
      }
      if (req.method === 'PATCH' && /^\/api\/employees\/[^/]+$/.test(url.pathname)) {
        const profile = decodeURIComponent(url.pathname.split('/')[3]); if (!safeProfile(profile) || !(await profiles()).some(p => p.id === profile)) return send(res, 404, { error: 'Unknown profile' })
        const input = await body(req); const people = await jsonFile('people.json', {})
        people[profile] = { name: String(input.name || '').slice(0, 80), role: String(input.role || '').slice(0, 120), appearance: Math.max(0, Math.min(3, Number(input.appearance) || 0)), desk: Math.max(0, Math.min(99, Number(input.desk) || 0)) }
        await saveJson('people.json', people); return send(res, 200, { ok: true })
      }
      if (req.method === 'GET' && /^\/api\/chat\/[^/]+$/.test(url.pathname)) { const profile = decodeURIComponent(url.pathname.split('/')[3]); if (!safeProfile(profile)) return send(res, 400, { error: 'Invalid profile' }); return send(res, 200, await history(profile)) }
      if (req.method === 'DELETE' && /^\/api\/chat\/[^/]+$/.test(url.pathname)) { const profile = decodeURIComponent(url.pathname.split('/')[3]); const index = await jsonFile('sessions.json', {}); delete index[profile]; await saveJson('sessions.json', index); return send(res, 200, { ok: true }) }
      if (req.method === 'POST' && /^\/api\/chat\/[^/]+$/.test(url.pathname)) {
        const profile = decodeURIComponent(url.pathname.split('/')[3]); const input = await body(req)
        if (!safeProfile(profile) || !(await profiles()).some(p => p.id === profile)) return send(res, 404, { error: 'Unknown profile' })
        if (typeof input.message !== 'string' || !input.message.trim() || input.message.length > 60000) return send(res, 400, { error: 'Message must be 1–60,000 characters' })
        if (running.has(profile)) return send(res, 409, { error: 'This employee is already working' })
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' })
        const event = (name, value) => res.write(`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`)
        const controller = new AbortController(); res.on('close', () => { if (!res.writableEnded) controller.abort() })
        try { const output = await chat(profile, input.message, controller.signal, delta => event('delta', { delta })); event('done', output) }
        catch (e) { event('error', { error: e.message }) }
        res.end(); return
      }
      if (req.method === 'GET' && url.pathname === '/api/capabilities') return send(res, 200, { directChat: true, streaming: !!apiUrl, ...await meetingCapability(), externalActivity: false, recentExternalActivity: !!apiUrl })
      return send(res, 404, { error: 'Not found' })
    }
    const dist = path.join(root, 'dist'); const requested = url.pathname === '/' ? '/index.html' : url.pathname
    const target = path.resolve(dist, '.' + decodeURIComponent(requested))
    if (!target.startsWith(dist + path.sep) && target !== path.join(dist, 'index.html')) return send(res, 403, { error: 'Forbidden' })
    const file = await readFile(target).catch(() => readFile(path.join(dist, 'index.html')))
    res.writeHead(200, { 'Content-Type': types[path.extname(target)] || 'application/octet-stream' }); res.end(file)
  } catch (error) { if (!res.headersSent) send(res, 500, { error: error.message }); else res.end() }
})
server.listen(port, host, () => console.log(`Hermes Office listening on http://${host}:${port}`))
