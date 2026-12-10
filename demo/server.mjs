import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from '../scripts/serve.mjs';

export const DEMO_BASE_PATH = '/__life_demo__/';
const root = new URL('../', import.meta.url);

// The development server adapts providers in its response, never the production source.
// Fail closed if app.js changes: an unmatched adapter must not fall back to real storage.
export function adaptDemoApp(source) {
  const replacements = [
    ['browserStorage = window.localStorage', 'browserStorage = demoStorage', 1],
    ['localDateKey()', 'demoToday()', 2],
    ["window.addEventListener('storage',", "window.addEventListener('life-demo-storage',", 1],
    ["if ('serviceWorker' in navigator && window.isSecureContext)", 'if (false)', 1],
  ];
  for (const [needle, replacement, expectedCount] of replacements) {
    if (source.split(needle).length - 1 !== expectedCount) throw new Error(`Demo adapter mismatch: ${needle}`);
    source = source.replaceAll(needle, replacement);
  }
  return `import { demoStorage, demoToday } from '../demo/runtime.js';\n${source}`;
}

export function createDemoServer() {
  const staticHandler = createStaticServer({ directory: fileURLToPath(root), basePath: DEMO_BASE_PATH }).listeners('request')[0];
  return http.createServer(async (request, response) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
      const pathname = new URL(request.url, 'http://localhost').pathname;
      if (pathname === '/') { response.writeHead(302, { Location: DEMO_BASE_PATH }).end(); return; }
      const relative = pathname.startsWith(DEMO_BASE_PATH) ? pathname.slice(DEMO_BASE_PATH.length) : null;
      let contents;
      let type = 'text/javascript; charset=utf-8';
      if (relative === '' || relative === 'index.html') {
        contents = (await readFile(new URL('index.html', root), 'utf8')).replace(/\s*<link rel="manifest"[^>]+>/, '');
        type = 'text/html; charset=utf-8';
      } else if (relative === 'src/app.js') {
        contents = adaptDemoApp(await readFile(new URL('src/app.js', root), 'utf8'));
      } else if (relative === 'demo/runtime.js' || relative === 'demo/data.js') {
        contents = await readFile(new URL(relative, root), 'utf8');
      } else if (relative === 'sw.js' || relative === 'manifest.webmanifest') {
        response.writeHead(404).end(); return;
      } else {
        staticHandler(request, response); return;
      }
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? undefined : contents);
    } catch {
      response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Demo adapter failed. Check demo/server.mjs against src/app.js.');
    }
  });
}
