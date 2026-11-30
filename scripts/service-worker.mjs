import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name !== 'sw.js')
  .map(entry => entry.parentPath.slice(4) + '/' + entry.name)
  .map(path => '.' + path)
  .sort();
const hash = createHash('sha256').update(readFileSync('scripts/worker.js'));
for (const path of files) hash.update(readFileSync('dist' + path.slice(1)));
const output = readFileSync('scripts/worker.js', 'utf8')
  .replace('__BUILD_ID__', hash.digest('hex').slice(0, 16))
  .replace('__PRECACHE__', JSON.stringify(['./', ...files.filter(path => !path.startsWith('./ocr/'))]));
writeFileSync('dist/sw.js', output);
