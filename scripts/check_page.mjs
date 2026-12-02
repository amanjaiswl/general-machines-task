// Headless smoke test of the app, the way a reviewer would first see it.
// Usage: node scripts/check_page.mjs [URL]   (default: serves ./app locally)
// Fails (exit 1) on console errors, page errors, failed requests or an empty page.
// Screenshots go to artifacts/ (gitignored).
import { chromium } from 'playwright';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm' };

async function serveApp() {
  const root = join(process.cwd(), 'app');
  const server = http.createServer(async (req, res) => {
    let p = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
    if (p.endsWith('/')) p += 'index.html';
    try {
      const body = await readFile(join(root, p));
      res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

const external = process.argv[2];
const { server, url } = external ? { server: null, url: external } : await serveApp();
const problems = [];
const browser = await chromium.launch();
await mkdir('artifacts', { recursive: true });

for (const [name, viewport] of [['desktop', { width: 1366, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport });
  page.on('console', m => { if (m.type() === 'error') problems.push(`[${name}] console: ${m.text()}`); });
  page.on('pageerror', e => problems.push(`[${name}] pageerror: ${e.message}`));
  page.on('requestfailed', r => problems.push(`[${name}] request failed: ${r.url()} ${r.failure()?.errorText}`));
  const t0 = Date.now();
  const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
  const ms = Date.now() - t0;
  if (!resp || !resp.ok()) problems.push(`[${name}] HTTP ${resp?.status()}`);
  const text = (await page.innerText('body')).trim();
  if (!text) problems.push(`[${name}] body has no text`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (overflow) problems.push(`[${name}] horizontal scroll`);
  await page.screenshot({ path: `artifacts/${name}.png`, fullPage: true });
  console.log(`${name}: loaded in ${ms} ms, title "${await page.title()}", screenshot artifacts/${name}.png`);
  await page.close();
}

await browser.close();
server?.close();
if (problems.length) { console.error('PROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log('OK: no console errors, page errors, failed requests or horizontal scroll.');
