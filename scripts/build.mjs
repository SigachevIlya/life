import { mkdir, readFile, writeFile, copyFile, readdir } from 'node:fs/promises';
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
for (const file of files) {
  const contents = await readFile(path.join(root, file));
  hash.update(file).update(contents);
  const target = path.join(output, file);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, file), target);
}
const worker = await readFile(path.join(root, 'sw.js'), 'utf8');
hash.update(worker);
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const revision = `${version}-${hash.digest('hex').slice(0, 16)}`;
await writeFile(path.join(output, 'sw.js'), worker.replace(/const REVISION = [^;]+;/, `const REVISION = ${JSON.stringify(revision)};`));
await writeFile(path.join(output, '.nojekyll'), '');
console.log(`LIFE. ${revision} built in dist/`);
