// Copies the few packages that cannot be bundled into dist/node_modules, so the portable app still runs
// without npm install. sharp is copied with its WebAssembly build, which works on every operating system.

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('node_modules');
const out = path.resolve('dist/node_modules');
const roots = ['sharp', '@img/sharp-wasm32', '@techstark/opencv-js', 'tesseract.js'];
const skip = /\.(map|md|d\.ts|ts)$|[\\/](docs?|tests?|examples|benchmarks?|src[\\/](?:tests?))[\\/]/i;

if (!fs.existsSync(path.join(root, '@img/sharp-wasm32'))) {
  console.error('Missing @img/sharp-wasm32. Run: npm install --no-save --force @img/sharp-wasm32');
  process.exit(1);
}

const done = new Set();
function copy(name) {
  if (done.has(name)) return;
  done.add(name);
  const from = path.join(root, name);
  if (!fs.existsSync(from)) return; // optional dependency for another platform
  const pkg = JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8'));
  fs.cpSync(from, path.join(out, name), {
    recursive: true,
    filter: (f) => {
      const rel = path.relative(from, f);
      if (rel.startsWith('node_modules')) return true;
      // tesseract.js-core: Node loads .js + .wasm; the .wasm.js variants are for browsers only
      if (name === 'tesseract.js-core' && /\.wasm\.js$/.test(rel)) return false;
      return !skip.test(rel);
    },
  });
  for (const dep of Object.keys(pkg.dependencies ?? {})) copy(dep);
}
fs.rmSync(out, { recursive: true, force: true });
roots.forEach(copy);

const size = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
console.log(`Runtime packages: ${done.size} copied to dist/node_modules (${(size(out) / 1e6).toFixed(0)} MB)`);
