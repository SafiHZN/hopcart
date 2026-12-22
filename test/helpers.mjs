import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('..', import.meta.url);

export function fixture(name) {
  return fs.readFileSync(new URL(`test/fixtures/${name}`, root), 'utf8');
}

export function source(rel) {
  return fs.readFileSync(new URL(`extension/${rel}`, root), 'utf8');
}

/**
 * Load a fixture page in jsdom and inject a Hopcart page helper the same way
 * Chrome would (as a classic script). Page scripts in the fixture don't run.
 * Records every event of the "acting" kinds so tests can prove none happened.
 */
export function loadPage(name, { url = 'https://shop.example/checkouts/cn/abc', helper = 'content/formfill.js', fetchImpl } = {}) {
  const dom = new JSDOM(fixture(name), { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const events = [];
  for (const t of ['click', 'dblclick', 'submit', 'keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'focus', 'focusin']) {
    w.document.addEventListener(t, (e) => events.push(`${t}:${e.target.id || e.target.name || e.target.tagName}`), true);
  }
  const changes = [];
  for (const t of ['input', 'change']) w.document.addEventListener(t, (e) => changes.push(`${t}:${e.target.name || e.target.id}`), true);
  let submitted = false;
  for (const form of w.document.forms) form.addEventListener('submit', (e) => { submitted = true; e.preventDefault(); });
  if (fetchImpl) w.fetch = fetchImpl;
  w.eval(source(helper));
  const NS = w.eval("globalThis[Symbol.for('hopcart.page-helpers')]");
  const expect = { origin: w.location.origin, path: w.location.pathname };
  return { dom, w, doc: w.document, NS, expect, events, changes, wasSubmitted: () => submitted };
}

export function byName(doc, name) {
  return doc.getElementsByName(name)[0];
}
