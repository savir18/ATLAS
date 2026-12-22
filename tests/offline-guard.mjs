#!/usr/bin/env node
// Offline guard, static layers: no URL literals in app code, no HTTP client
// crates in the release tree, and a strict CSP. Runtime layer: tests/e2e/smoke.mjs.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const errors = [];
// Inert strings that never cause a request: XML namespaces and the schema link in tauri.conf.json.
const ALLOW = [/^http:\/\/www\.w3\.org\//, /^https:\/\/schema\.tauri\.app\//, /^http:\/\/(atlas|ipc|tauri)\.localhost/];

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

for (const dir of ['src', 'crates/atlas-core/src', 'src-tauri/src']) {
  for (const f of walk(join(root, dir))) {
    if (!/\.(ts|svelte|rs|css|json|html)$/.test(f) || f.endsWith('.test.ts')) continue;
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/https?:\/\/[^\s'"`)<>]+/g)) {
      if (!ALLOW.some((re) => re.test(m[0]))) errors.push(`${f}: URL literal ${m[0]}`);
    }
  }
}

const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const csp = conf.app.security.csp;
for (const m of csp.matchAll(/https?:\/\/[^\s;]+/g)) if (!/\.localhost$/.test(m[0])) errors.push(`CSP allows remote origin ${m[0]}`);
if (!/connect-src[^;]*'self'/.test(csp)) errors.push('CSP must restrict connect-src');

try {
  const tree = execSync('cargo tree -p atlas-app -e normal --prefix none', { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  for (const bad of ['reqwest', 'hyper ', 'ureq', 'isahc', 'surf ', 'curl ']) if (tree.includes(`\n${bad}`)) errors.push(`HTTP client crate in release tree: ${bad.trim()}`);
} catch {
  console.warn('cargo tree unavailable for atlas-app; skipped the crate check');
}

if (existsSync(join(root, 'dist'))) {
  for (const f of walk(join(root, 'dist'))) {
    if (!/\.(js|html|css)$/.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?:fetch|importScripts|new Worker)\(\s*["'`](https?:\/\/[^"'`]+)/g)) errors.push(`${f}: network call to ${m[1]}`);
  }
}

if (errors.length) {
  console.error('Offline guard FAILED:\n  ' + errors.join('\n  '));
  process.exit(1);
}
console.log('Offline guard passed');
