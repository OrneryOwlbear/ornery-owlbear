// Tiny static server for testing on your own Wi-Fi: `node dev-server.mjs`
// (Accounts still talk to your Supabase project; add this address to
//  Supabase → Authentication → URL Configuration → Redirect URLs.)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { networkInterfaces } from 'node:os';
const ROOT = new URL('.', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 8888);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
http.createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  try { const data = await readFile(join(ROOT, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(data); }
  catch { res.writeHead(404); res.end('Not found'); }
}).listen(PORT, () => {
  const ips = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  console.log(`Hearthsheet: http://localhost:${PORT}\n${ips.map((ip) => `  http://${ip}:${PORT}   (phones on the same Wi-Fi)`).join('\n')}`);
});
