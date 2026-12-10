import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const publicNames = new Set(['index.html', 'styles.css', 'manifest.webmanifest', 'sw.js', '.nojekyll']);

export function createStaticServer({ directory = projectRoot, basePath = '/' } = {}) {
  return http.createServer(async (request, response) => {
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
      const url = new URL(request.url, 'http://localhost');
      const pathname = decodeURIComponent(url.pathname);
      if (basePath !== '/' && pathname === basePath.slice(0, -1)) { response.writeHead(301, { Location: basePath }).end(); return; }
      if (!pathname.startsWith(basePath)) { response.writeHead(404).end(); return; }
      let relative = pathname.slice(basePath.length);
      if (!relative) relative = 'index.html';
      if (!publicNames.has(relative) && !/^(src|icons)\/[a-zA-Z0-9._-]+$/.test(relative)) { response.writeHead(404).end(); return; }
      const file = path.resolve(directory, relative);
      const info = await stat(file);
      if (!info.isFile()) { response.writeHead(404).end(); return; }
      const content = await readFile(file);
      response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch { response.writeHead(404).end(); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const portIndex = process.argv.indexOf('--port');
  const port = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4173;
  const baseIndex = process.argv.indexOf('--base');
  const basePath = baseIndex >= 0 ? `/${process.argv[baseIndex + 1].replace(/^\/+|\/+$/g, '')}/` : '/';
  const directory = process.argv.includes('--dist') ? path.join(projectRoot, 'dist') : projectRoot;
  const server = createStaticServer({ directory, basePath });
  server.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`LIFE. http://localhost:${port}${basePath}`));
}
