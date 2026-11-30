import { stripTypeScriptTypes } from 'node:module';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const ocr = existsSync('node_modules/tesseract.js/dist/tesseract.min.js');
execFileSync(process.execPath, ['scripts/prepare.mjs', ...(ocr ? ['--ocr'] : [])], { stdio: 'inherit' });
rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
if (!ocr) rmSync('dist/ocr', { recursive: true, force: true });
mkdirSync('dist/src');
for (const file of readdirSync('src').filter(file => file.endsWith('.ts'))) {
  writeFileSync('dist/src/' + file.replace(/\.ts$/, '.js'), stripTypeScriptTypes(readFileSync('src/' + file, 'utf8')));
}
cpSync('src/style.css', 'dist/src/style.css');
writeFileSync('dist/index.html', readFileSync('index.html', 'utf8').replace('src/main.ts', 'src/main.js'));
execFileSync(process.execPath, ['scripts/service-worker.mjs'], { stdio: 'inherit' });
