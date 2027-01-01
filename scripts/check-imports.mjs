// Fails if a relative import points at a file that is not in the repo.
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const entries = process.argv.slice(2);
const seen = new Set();
const queue = [...entries];
const missing = [];

while (queue.length > 0) {
  const file = queue.pop();
  if (seen.has(file)) continue;
  seen.add(file);
  const source = await readFile(file, 'utf8');
  const specifiers = [...source.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map((match) => match[1]);
  for (const specifier of specifiers) {
    const target = resolve(dirname(file), specifier);
    try {
      await stat(target);
      if (target.endsWith('.mjs') || target.endsWith('.js')) queue.push(target);
    } catch {
      missing.push(`${file} -> ${specifier}`);
    }
  }
}

if (missing.length > 0) {
  console.error('missing imports:\n' + missing.join('\n'));
  process.exit(1);
}
console.log(`ok: ${seen.size} files, every relative import resolves`);
