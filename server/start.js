import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { api } from './api.js';
import { basePath } from '../shared/base-path.js';

const root = resolve(process.env.MASSLINK_DIST_DIR || 'dist');
const index = resolve(root, 'index.html');
if (!existsSync(index)) {
  console.error('请先执行 npm run build。');
  process.exit(1);
}
const built = basePath(readFileSync(index, 'utf8').match(/<meta name="masslink-base" content="([^"]+)"/)?.[1]);
const base = basePath(process.env.MASSLINK_BASE_PATH ?? built);
if (base !== built) throw new Error('The build base and configured MASSLINK_BASE_PATH differ');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.ico': 'image/x-icon' };
const port = Number(process.env.MASSLINK_PORT || 5173);
const bind = process.env.MASSLINK_BIND || '127.0.0.1';
const publicHosts = new Set((process.env.MASSLINK_PUBLIC_HOST || '').split(',').map((host) => host.trim()).filter(Boolean));
createServer((req, res) => {
  const host = req.headers.host || '';
  if (!host || (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) && !publicHosts.has(host))) {
    res.writeHead(421).end();
    return;
  }
  const incoming = new URL(req.url, 'http://127.0.0.1');
  if (base !== '/') {
    if (incoming.pathname === base.slice(0, -1)) {
      res.writeHead(308, { Location: base + incoming.search }).end();
      return;
    }
    if (!incoming.pathname.startsWith(base)) {
      res.writeHead(404).end();
      return;
    }
    req.url = '/' + incoming.pathname.slice(base.length) + incoming.search;
  }
  api(req, res, () => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const target = resolve(root, '.' + path);
    if (target !== root && !target.startsWith(root + sep)) {
      res.writeHead(404).end();
      return;
    }
    const found = existsSync(target) && statSync(target).isFile();
    if (!found && path.startsWith('/assets/')) {
      res.writeHead(404).end();
      return;
    }
    const file = found ? target : index;
    res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', file === index ? 'no-cache' : 'public, max-age=31536000, immutable');
    createReadStream(file).pipe(res);
  }, base);
}).listen(port, bind, () => console.log('MassLink http://' + bind + ':' + port + base));
