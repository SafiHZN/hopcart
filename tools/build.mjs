// Builds Hopcart:
//   dist/hopcart/                     the extension (store version)
//   dist/hopcart-test/                same, with test hooks, for automated tests only
//   dist/hopcart-<v>-chrome.zip       upload to the Chrome Web Store
//   dist/hopcart-<v>-edge.zip         upload to Microsoft Edge Add-ons
//   dist/hopcart-<v>-manual.zip       for people installing by hand (with instructions)
//   dist/hopcart-manual.zip           the same file under a name that never changes,
//                                     so the website's "latest" download link always works
// Fails if the safety scan finds anything.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { scanExtension } from './safety-scan.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'extension');
const DIST = process.env.HOPCART_DIST ? path.resolve(process.env.HOPCART_DIST) : path.join(ROOT, 'dist');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function fail(problems, label) {
  console.error(`Safety scan FAILED for ${label}:`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
const v = manifest.version;

let problems = scanExtension(SRC, { release: true });
if (problems.length) fail(problems, 'source');

fs.rmSync(DIST, { recursive: true, force: true });
const prod = path.join(DIST, 'hopcart');
copyDir(SRC, prod);
problems = scanExtension(prod, { release: true });
if (problems.length) fail(problems, 'store build');

// Test build: lets the automated tests open the panel as a normal tab and use
// local test pages. Never published.
const test = path.join(DIST, 'hopcart-test');
copyDir(SRC, test);
fs.writeFileSync(path.join(test, 'lib/flags.js'), 'export const TEST_MODE = true;\n');
// Made-up forwarders, so tests don't depend on real companies' prices.
fs.copyFileSync(path.join(ROOT, 'test/fixtures/forwarder-facts.js'), path.join(test, 'lib/forwarder-facts.js'));
const tm = JSON.parse(fs.readFileSync(path.join(test, 'manifest.json'), 'utf8'));
tm.name = `${tm.name} (TEST BUILD)`.slice(0, 75);
tm.host_permissions = ['http://127.0.0.1/*', 'http://*.test/*'];
fs.writeFileSync(path.join(test, 'manifest.json'), JSON.stringify(tm, null, 2));
problems = scanExtension(test, { testBuild: true });
if (problems.length) fail(problems, 'test build');

function zipDir(dir, out) {
  execFileSync('zip', ['-r', '-X', '-q', out, '.'], { cwd: dir });
}
zipDir(prod, path.join(DIST, `hopcart-${v}-chrome.zip`));
zipDir(prod, path.join(DIST, `hopcart-${v}-edge.zip`));

// Manual-install bundle: the extension folder plus plain instructions.
const manualRoot = path.join(DIST, 'manual');
copyDir(prod, path.join(manualRoot, 'hopcart'));
fs.copyFileSync(path.join(ROOT, 'store', 'INSTALL.txt'), path.join(manualRoot, 'HOW-TO-INSTALL.txt'));
execFileSync('zip', ['-r', '-X', '-q', path.join(DIST, `hopcart-${v}-manual.zip`), '.'], { cwd: manualRoot });
fs.copyFileSync(path.join(DIST, `hopcart-${v}-manual.zip`), path.join(DIST, 'hopcart-manual.zip'));
fs.rmSync(manualRoot, { recursive: true, force: true });

console.log(`Built Hopcart ${v}:`);
for (const f of fs.readdirSync(DIST)) {
  const p = path.join(DIST, f);
  const st = fs.statSync(p);
  console.log(`  ${f}${st.isDirectory() ? '/' : ` (${Math.round(st.size / 1024)} KB)`}`);
}
