// Loopback-only acceptance adapter. Production Nginx/cache acceptance is separate.
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
const root = resolve(process.env.JOURNEY_DIST)
const api = process.env.JOURNEY_API
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }
http.createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if (path.startsWith('/internal/') || path.startsWith('/actuator')) { res.writeHead(404).end(); return }
    if (path.startsWith('/api/') || path.startsWith('/media/hls/')) {
      const media = path.startsWith('/media/')
      const headers = { ...req.headers, host: new URL(api).host }
      delete headers['x-media-edge']; delete headers['x-media-path']; delete headers['content-length']
      if (media) {
        delete headers.authorization
        headers['x-media-edge'] = process.env.JOURNEY_EDGE
        headers['x-media-path'] = req.url
        const authorized = await fetch(api + '/internal/media/authorize', { headers })
        if (authorized.status !== 204) { res.writeHead(authorized.status, { 'Cache-Control': 'no-store' }).end(); return }
      }
      const chunks = []; for await (const chunk of req) chunks.push(chunk)
      const response = await fetch(api + (media ? '/internal/media/content' : req.url), {
        method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks), redirect: 'manual',
      })
      const outgoing = Object.fromEntries(response.headers)
      delete outgoing['set-cookie']; delete outgoing['content-encoding']; delete outgoing['content-length']; delete outgoing['transfer-encoding']
      const cookies = response.headers.getSetCookie()
      if (cookies.length) outgoing['set-cookie'] = cookies
      if (media) outgoing['cache-control'] = 'no-store'
      res.writeHead(response.status, outgoing).end(Buffer.from(await response.arrayBuffer())); return
    }
    const file = resolve(root, '.' + decodeURIComponent(path))
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(404).end(); return }
    let bytes
    try { bytes = await readFile(file) } catch { bytes = await readFile(resolve(root, 'index.html')) }
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'text/html' }).end(bytes)
  } catch (error) {
    console.error('Fixture upstream failure:', error.message, error.cause?.message ?? '')
    res.writeHead(502, { 'Cache-Control': 'no-store' }).end('Local fixture upstream unavailable')
  }
}).listen(Number(process.env.JOURNEY_PORT), '127.0.0.1')
