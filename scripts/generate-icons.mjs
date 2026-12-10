// Deterministic PNG export of the code-native icon; no image dependencies.
import { deflateSync } from 'node:zlib';
import { writeFile } from 'node:fs/promises';

const cells = [[144, 144], [224, 144], [144, 224], [224, 224], [304, 224], [144, 304], [224, 304], [304, 304]];
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}
function inside(x, y) {
  return cells.some(([left, top]) => {
    if (x < left || x > left + 64 || y < top || y > top + 64) return false;
    const dx = Math.max(left + 8 - x, 0, x - (left + 56));
    const dy = Math.max(top + 8 - y, 0, y - (top + 56));
    return dx * dx + dy * dy <= 64;
  });
}
for (const [filename, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['icon-maskable-512.png', 512], ['apple-touch-icon.png', 180]]) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let coverage = 0;
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
        if (inside((x + (sx + .5) / 4) * 512 / size, (y + (sy + .5) / 4) * 512 / size)) coverage++;
      }
      const ratio = coverage / 16;
      const index = y * (size * 3 + 1) + 1 + x * 3;
      [128, 0, 32].forEach((value, channel) => { raw[index + channel] = Math.round(20 + (value - 20) * ratio); });
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  await writeFile(new URL(`../icons/${filename}`, import.meta.url), png);
}
console.log('Generated 180, 192 and 512 px application icons.');
