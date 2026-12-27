// Copies the web app (the files at the repo root) into www/ for the Android build.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const www = join(here, '..', 'www');
const parts = ['index.html', 'css', 'js', 'fonts'];
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const p of parts) cpSync(join(root, p), join(www, p), { recursive: true });
console.log(`Copied ${parts.join(', ')} into www/`);
