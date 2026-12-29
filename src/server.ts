// Read-only viewer for out/results.json. It cannot send anything.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const ROUTES: Record<string, { file: string; type: string }> = {
  '/': { file: join(root, 'web', 'index.html'), type: 'text/html; charset=utf-8' },
  '/app.js': { file: join(root, 'web', 'app.js'), type: 'text/javascript; charset=utf-8' },
  '/api/results': { file: join(root, 'out', 'results.json'), type: 'application/json; charset=utf-8' },
};

createServer(async (req, res) => {
  // Reject other Host headers so a web page cannot reach this through DNS rebinding.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return void res.writeHead(403).end();
  const route = ROUTES[req.url ?? ''];
  if (req.method !== 'GET' || !route) return void res.writeHead(404).end('Not found');
  try {
    const body = await readFile(route.file);
    res.writeHead(200, {
      'content-type': route.type,
      'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'",
      'x-content-type-options': 'nosniff',
    }).end(body);
  } catch {
    res.writeHead(404).end('No results yet. Run "npm start" first.');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Inbox viewer: http://localhost:${PORT}`));
