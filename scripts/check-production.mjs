import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { LIFE_START_DATE } from '../src/calendar.js';

const root = new URL('../', import.meta.url);
const directory = new URL('dist/', root);
const expected = [
  '.nojekyll', 'index.html', 'styles.css', 'manifest.webmanifest', 'sw.js',
  'src/app.js', 'src/calendar.js', 'src/storage.js', 'src/timeline.js', 'src/pwa.js',
  'icons/icon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png',
  'icons/icon-512.png', 'icons/icon-maskable-512.png',
].sort();
async function listFiles(base, prefix = '') {
  const result = [];
  for (const entry of await readdir(base, { withFileTypes: true })) {
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) result.push(...await listFiles(new URL(`${entry.name}/`, base), `${name}/`));
    else { assert.ok(entry.isFile(), `Unsupported build entry: ${name}`); result.push(name); }
  }
  return result;
}
assert.deepEqual((await listFiles(directory)).sort(), expected, 'Unexpected or missing production file');
assert.equal(LIFE_START_DATE, '2026-12-10');
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
assert.equal(version, '0.2.4');
for (const name of ['src/app.js', 'src/calendar.js', 'src/storage.js', 'src/timeline.js', 'src/pwa.js']) {
  const contents = await readFile(new URL(name, directory), 'utf8');
  const original = contents.replace(/\?v=\d+\.\d+\.\d+-[a-f0-9]+(?=['"])/g, '');
  assert.equal(original, await readFile(new URL(name, root), 'utf8'));
  assert.ok(!/demoStorage|demoToday|DEMO_MARKED_INDICES|__life_demo__/.test(contents), `Demo code in ${name}`);
}
const worker = await readFile(new URL('sw.js', directory), 'utf8');
assert.ok(worker.includes(`"${version}-`));
assert.ok(!worker.includes(`${version}-dev`));
const revision = JSON.parse(worker.match(/const REVISION = ("[^"]+");/)[1]);
const html = await readFile(new URL('index.html', directory), 'utf8');
for (const name of ['styles.css', 'src/app.js', 'manifest.webmanifest']) assert.ok(html.includes(`./${name}?v=${revision}`));
const resources = JSON.parse(worker.match(/const APP_FILES = (\[[\s\S]*?\]);/)[1]);
assert.equal(resources.length, 14);
assert.ok(resources.every((name) => name === './' || name === './index.html' || name.endsWith(`?v=${revision}`)));
for (const name of ['src/app.js', 'src/storage.js', 'src/timeline.js']) {
  const contents = await readFile(new URL(name, directory), 'utf8');
  for (const match of contents.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) assert.ok(match[1].endsWith(`?v=${revision}`));
}
console.log(`Production ${version}: 15 allowed files; local demo, test data and development files excluded.`);
