import crypto from 'node:crypto'

const rawUrl = process.env.HERMES_GATEWAY_URL || ''
const token = process.env.HERMES_GATEWAY_TOKEN || ''

export function gatewayConfigured() { return !!(rawUrl && token) }

export async function gatewayRpc(method, params = {}, timeoutMs = 15000) {
  if (!gatewayConfigured()) throw new Error('The Hermes gateway WebSocket is not configured')
  const url = new URL(rawUrl)
  if (url.protocol === 'http:') url.protocol = 'ws:'
  if (url.protocol === 'https:') url.protocol = 'wss:'
  if (!['ws:', 'wss:'].includes(url.protocol)) throw new Error('Invalid Hermes gateway URL')
  if (!url.pathname.endsWith('/api/ws')) url.pathname = `${url.pathname.replace(/\/$/, '')}/api/ws`
  url.searchParams.set('token', token)
  const id = crypto.randomUUID()
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      ws.close()
      error ? reject(error) : resolve(value)
    }
    const timer = setTimeout(() => finish(new Error(`Hermes gateway ${method} timed out`)), timeoutMs)
    ws.addEventListener('open', () => ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params })))
    ws.addEventListener('message', event => {
      for (const line of String(event.data).split('\n')) {
        if (!line.trim()) continue
        try {
          const frame = JSON.parse(line)
          if (frame.id !== id) continue
          if (frame.error) finish(new Error(frame.error.message || `Hermes gateway ${method} failed`))
          else finish(null, frame.result)
        } catch (error) { finish(error) }
      }
    })
    ws.addEventListener('error', () => finish(new Error('Could not connect to the Hermes gateway WebSocket')))
    ws.addEventListener('close', () => { if (!settled) finish(new Error('Hermes gateway closed the connection')) })
  })
}
