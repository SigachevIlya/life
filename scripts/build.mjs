import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
const files = ['index.html', 'styles.css', 'manifest.webmanifest'];
for (const directory of ['src', 'icons']) {
  for (const name of (await readdir(path.join(root, directory))).sort()) files.push(`${directory}/${name}`);
}
const hash = createHash('sha256');
const sources = new Map();
for (const file of files) {
  const contents = await readFile(path.join(root, file));
  sources.set(file, contents);
  hash.update(file).update(contents);
}
const worker = await readFile(path.join(root, 'sw.js'), 'utf8');
hash.update(worker);
hash.update(await readFile(fileURLToPath(import.meta.url)));
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const revision = `${version}-${hash.digest('hex').slice(0, 16)}`;
for (const [file, raw] of sources) {
  let contents = raw;
  if (file === 'index.html') {
    contents = raw.toString('utf8').replace(/((?:href|src)=")(\.\/[^"?]+\.(?:css|js|webmanifest|svg|png))(")/g, `$1$2?v=${revision}$3`);
  } else if (file.endsWith('.js')) {
    contents = raw.toString('utf8').replace(/(\bfrom\s+['"])(\.[^'"]+\.js)(['"])/g, `$1$2?v=${revision}$3`);
  } else if (file === 'manifest.webmanifest') {
    const manifest = JSON.parse(raw.toString('utf8'));
    for (const icon of manifest.icons) icon.src += `?v=${revision}`;
    contents = `${JSON.stringify(manifest, null, 2)}\n`;
  }
  const target = path.join(output, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, contents);
}
const resources = ['./', './index.html', ...files.filter((file) => file !== 'index.html').map((file) => `./${file}?v=${revision}`)];
const builtWorker = worker
  .replace(/const REVISION = [^;]+;/, `const REVISION = ${JSON.stringify(revision)};`)
  .replace(/const APP_FILES = \[[\s\S]*?\];/, `const APP_FILES = ${JSON.stringify(resources, null, 2)};`);
await writeFile(path.join(output, 'sw.js'), builtWorker);
await writeFile(path.join(output, '.nojekyll'), '');
console.log(`LIFE. ${revision} built in dist/`);
