// Static safety checks on Hopcart's code. The build fails if any finds a
// problem. They back up the promises Hopcart makes with checks on the code
// itself, working on the parsed syntax tree (not on text), with allowlists.
//
// This is a backstop, not a proof: it catches mistakes and common tricks.
// Reviews and the real-browser tests cover behavior.

import fs from 'node:fs';
import path from 'node:path';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const AI_URL_PREFIXES = ['https://generativelanguage.googleapis.com/', 'https://api.anthropic.com/'];
// Not web requests: the SVG namespace name used to create icons.
const NOT_REQUESTS = new Set(['http://www.w3.org/2000/svg']);
const PAGE_FILES = ['content/extract.js', 'content/formfill.js'];
const PAGE_CALLS = {
  extract: "() => globalThis[Symbol.for('hopcart.page-helpers')].extract()",
  scan: "() => globalThis[Symbol.for('hopcart.page-helpers')].scan()",
  fill: "(fills, expect) => globalThis[Symbol.for('hopcart.page-helpers')].fill(fills, expect)",
  clearMarks: "() => globalThis[Symbol.for('hopcart.page-helpers')].clearMarks()",
};
const PAGE_CALL_FILE = { extract: 'content/extract.js', scan: 'content/formfill.js', fill: 'content/formfill.js', clearMarks: 'content/formfill.js' };

// Browser APIs extension pages may use, and which of their members.
const CHROME_API = {
  runtime: ['getManifest', 'onInstalled', 'onStartup'],
  storage: ['local', 'session', 'onChanged'],
  tabs: ['query', 'get', 'create', 'onActivated', 'onUpdated'],
  windows: ['getCurrent', 'onFocusChanged'],
  permissions: ['request', 'contains', 'getAll', 'remove', 'onAdded', 'onRemoved'],
  sidePanel: ['open', 'setPanelBehavior'],
  scripting: ['executeScript'],
  contextMenus: ['create', 'removeAll', 'onClicked'],
  action: ['onClicked'],
};

// Never allowed anywhere in Hopcart.
const BANNED_IDENTIFIERS_ALL = new Set(['eval', 'Function', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Image', 'Audio', 'Worker', 'SharedWorker', 'importScripts', 'Reflect', 'Proxy']);
const BANNED_MEMBERS_ALL = new Set(['sendBeacon', 'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'write', 'writeln', 'cookie', 'registerContentScripts', 'updateContentScripts', 'insertCSS', '__proto__', '__defineGetter__', '__defineSetter__']);
const BANNED_KEYS_ALL = new Set(['world', 'allFrames', 'frameIds', 'matchAboutBlank', 'matchOriginAsFallback', 'injectImmediately']);

// Extra rules for the two scripts that run inside web pages.
const BANNED_IDENTIFIERS_PAGE = new Set([
  ...BANNED_IDENTIFIERS_ALL,
  'MouseEvent', 'PointerEvent', 'KeyboardEvent', 'SubmitEvent', 'TouchEvent', 'InputEvent', 'WheelEvent', 'DragEvent', 'FocusEvent', 'CustomEvent', 'UIEvent',
  'BroadcastChannel', 'MessageChannel', 'open', 'top', 'parent', 'opener', 'frames', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore', 'chrome', 'browser', 'navigator', 'fetch', 'history',
]);
// The same names as properties (window.fetch, globalThis.navigator, ...). "top"
// and "parent" are left out: they are also ordinary property names (rect.top).
const BANNED_GLOBAL_MEMBERS_PAGE = new Set([...BANNED_IDENTIFIERS_PAGE].filter((n) => n !== 'top' && n !== 'parent'));
// Elements page scripts may create (Hopcart's note on the page).
const PAGE_ELEMENTS = new Set(['div', 'style', 'p', 'button']);
// Properties that load or send to an address.
const URL_PROPS = new Set(['src', 'href', 'srcset', 'srcdoc', 'action', 'formAction', 'formaction', 'poster', 'ping', 'background', 'codebase']);
// Read-only lookup tables page scripts may index with a computed name.
const PAGE_TABLES = new Set(['AC_FIELD']);
const BANNED_MEMBERS_PAGE = new Set([
  ...BANNED_MEMBERS_ALL,
  'click', 'submit', 'requestSubmit', 'focus', 'blur', 'select', 'showPicker', 'createEvent', 'initEvent', 'initMouseEvent', 'initKeyboardEvent', 'initUIEvent',
  'postMessage', 'execCommand', 'contentWindow', 'contentDocument', 'frames', 'opener', 'open', 'files', 'checked', 'selected', 'call', 'apply', 'bind',
  'prototype', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'requestFullscreen', 'requestPointerLock', 'assign', 'reload', 'navigate', 'location',
]);
const PAGE_ATTRS_ALLOWED = /^(role|aria-[a-z-]+|data-hopcart-[a-z-]+)$/;

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

function parse(src) {
  const opts = { ecmaVersion: 'latest', allowHashBang: true, locations: true };
  try {
    return acorn.parse(src, { ...opts, sourceType: 'module' });
  } catch {
    return acorn.parse(src, { ...opts, sourceType: 'script' });
  }
}

const isStr = (n) => n && n.type === 'Literal' && typeof n.value === 'string';
function propName(m) {
  if (!m || m.type !== 'MemberExpression') return null;
  if (!m.computed && m.property.type === 'Identifier') return m.property.name;
  if (m.computed && m.property.type === 'Literal' && (typeof m.property.value === 'string' || typeof m.property.value === 'number')) return String(m.property.value);
  return null;
}
function dynamicComputed(m) {
  return m && m.type === 'MemberExpression' && m.computed && m.property.type !== 'Literal';
}
/** "chrome.tabs.query" for a chain of plain identifiers/properties, else null. */
function chain(n) {
  if (n.type === 'Identifier') return n.name;
  if (n.type === 'ThisExpression') return 'this';
  if (n.type === 'MemberExpression') {
    const base = chain(n.object);
    const p = propName(n);
    return base && p ? `${base}.${p}` : null;
  }
  return null;
}
function squash(s) {
  return String(s).replace(/\s+/g, ' ').trim();
}
/** Root identifier of a member chain (chrome.tabs.query -> chrome), or null. */
function rootOf(n) {
  while (n && n.type === 'MemberExpression') n = n.object;
  return n && n.type === 'Identifier' ? n.name : null;
}
/** A computed read page scripts may do: array/list indexes, the namespace, data tables. */
function okComputedRead(m) {
  const p = m.property;
  if (p.type === 'Literal' && typeof p.value === 'number') return true;
  if (m.object.type === 'Identifier' && m.object.name === 'globalThis' && p.type === 'Identifier' && p.name === 'KEY') return true;
  if (m.object.type === 'Identifier' && PAGE_TABLES.has(m.object.name)) return true;
  // list[loc.nameIndex], el.options[el.selectedIndex]: only on a list made by a call, or on .options
  if (p.type === 'MemberExpression' && !p.computed && ['nameIndex', 'acIndex', 'selectedIndex'].includes(p.property.name) && (m.object.type === 'CallExpression' || propName(m.object) === 'options')) return true;
  if (p.type === 'BinaryExpression' && p.operator === '-' && p.left.type === 'MemberExpression' && propName(p.left) === 'length' && p.right.type === 'Literal') return true;
  return false;
}
const hasUrlText = (v) => /url\s*\(|@import/i.test(String(v));
const STYLE_PROPS_PAGE = new Set(['outline', 'outlineOffset', 'cssText']);
const PAGE_BANNED_REFLECTION = new Set(['getOwnPropertyDescriptors', 'getPrototypeOf', 'setPrototypeOf', 'defineProperties', 'getOwnPropertyNames', '__lookupGetter__', '__lookupSetter__', 'insertRule', 'sheet', 'adoptedStyleSheets', 'replaceSync', 'setProperty', 'CSSStyleSheet']);
const GLOBAL_OBJECTS = new Set(['window', 'globalThis', 'self', 'document', 'frames']);

/** Page scripts: KEY and AC_FIELD must each be one top-level const with the expected value. */
function checkPageNames(rel, ast, problems) {
  const decls = { KEY: [], AC_FIELD: [] };
  const note = (id, node, kind) => {
    if (id && decls[id.name]) decls[id.name].push({ node, kind });
  };
  walk.full(ast, (n) => {
    if (n.type === 'VariableDeclarator') {
      const ids = [];
      walk.full(n.id, (x) => x.type === 'Identifier' && ids.push(x));
      for (const id of ids) note(id, n, 'var');
    }
    if (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') {
      if (n.id) note(n.id, n, 'fn');
      for (const p of n.params) walk.full(p, (x) => x.type === 'Identifier' && note(x, n, 'param'));
    }
    if (n.type === 'CatchClause' && n.param) walk.full(n.param, (x) => x.type === 'Identifier' && note(x, n, 'param'));
    if (n.type === 'ClassDeclaration' && n.id) note(n.id, n, 'class');
    if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && decls[n.left.name]) problems.push(`${rel}: assigns to ${n.left.name}`);
  });
  for (const [name, list] of Object.entries(decls)) {
    if (!list.length) continue;
    const ok = list.length === 1 && list[0].kind === 'var' && list[0].node.id.type === 'Identifier';
    const init = ok ? list[0].node.init : null;
    const okInit = name === 'KEY' ? chain(init?.callee || {}) === 'Symbol.for' && isStr(init.arguments[0]) && init.arguments[0].value === 'hopcart.page-helpers' : init?.type === 'ObjectExpression' && init.properties.every((p) => p.type === 'Property' && isStr(p.value));
    if (!ok || !okInit) problems.push(`${rel}: ${name} must be declared once, with its expected value`);
  }
}
const isLocalPath = (v) => typeof v === 'string' && !/[:\\]/.test(v) && !v.startsWith('//');

function stringsIn(ast) {
  const out = [];
  walk.full(ast, (n) => {
    if (isStr(n)) out.push({ value: n.value, node: n });
    if (n.type === 'TemplateLiteral') for (const q of n.quasis) out.push({ value: q.value.cooked ?? q.value.raw, node: q, template: n });
  });
  return out;
}

/** Is this Identifier node a real reference (not a property name or key)? */
function isReference(node, ancestors) {
  const parent = ancestors[ancestors.length - 2];
  if (!parent) return true;
  if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return false;
  if ((parent.type === 'Property' || parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') && parent.key === node && !parent.computed) return parent.shorthand === true;
  if (parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') return false;
  return true;
}

function checkJs(rel, src, problems, ctx) {
  let ast;
  try {
    ast = parse(src);
  } catch (e) {
    problems.push(`${rel}: doesn't parse (${e.message})`);
    return;
  }
  const page = rel.startsWith('content/');
  const at = (n) => `${rel}:${n.loc?.start?.line ?? '?'}`;
  if (page) {
    checkPageNames(rel, ast, problems);
    ctx.styleVars = new Set();
    walk.full(ast, (n) => {
      if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier' && n.init?.type === 'CallExpression' && propName(n.init.callee) === 'createElement' && isStr(n.init.arguments[0]) && n.init.arguments[0].value === 'style') ctx.styleVars.add(n.id.name);
    });
  }
  const bannedIds = page ? BANNED_IDENTIFIERS_PAGE : BANNED_IDENTIFIERS_ALL;
  const bannedMembers = page ? BANNED_MEMBERS_PAGE : BANNED_MEMBERS_ALL;
  let fetchCount = 0;

  walk.fullAncestor(ast, (n, _s, ancestors) => {
    switch (n.type) {
      case 'Identifier':
        if (!page && n.name === 'chrome' && isReference(n, ancestors)) checkChromeUse(n, ancestors, problems, at);
        if (page && n.name === 'Event' && isReference(n, ancestors)) {
          const parent = ancestors[ancestors.length - 2];
          if (!(parent?.type === 'NewExpression' && parent.callee === n)) problems.push(`${at(n)}: uses Event other than in new Event(...)`);
        }
        if (!page && n.name === 'fetch' && isReference(n, ancestors)) {
          const parent = ancestors[ancestors.length - 2];
          if (!(parent?.type === 'CallExpression' && parent.callee === n)) problems.push(`${at(n)}: uses fetch as a value`);
        }
        if (bannedIds.has(n.name) && isReference(n, ancestors)) {
          const parent = ancestors[ancestors.length - 2];
          const isAllowedFetch = page && n.name === 'fetch' && rel === 'content/extract.js' && parent?.type === 'CallExpression' && parent.callee === n;
          if (!isAllowedFetch) problems.push(`${at(n)}: uses ${n.name}`);
        }
        break;
      case 'MemberExpression': {
        const p = propName(n);
        if (p && bannedMembers.has(p)) {
          // Two exact patterns the form filler needs:
          //   d.set.call(el, value)   (the box's own value setter, like typing)
          //   X.prototype              only as Object.getOwnPropertyDescriptor(X.prototype, 'value')
          const parent = ancestors[ancestors.length - 2];
          const okCall = page && p === 'call' && n.object.type === 'MemberExpression' && propName(n.object) === 'set' && n.object.object.type === 'Identifier' && parent?.type === 'CallExpression' && parent.callee === n;
          const okProto =
            page &&
            p === 'prototype' &&
            /^HTML(Input|Select|TextArea)Element$/.test(n.object.name || '') &&
            parent?.type === 'CallExpression' &&
            parent.arguments[0] === n &&
            chain(parent.callee) === 'Object.getOwnPropertyDescriptor' &&
            isStr(parent.arguments[1]) &&
            parent.arguments[1].value === 'value';
          if (!okCall && !okProto) problems.push(`${at(n)}: uses .${p}`);
        }
        if (page && n.object.type === 'Identifier' && n.object.name === 'location' && !['origin', 'href', 'pathname', 'hostname', 'protocol', 'host', 'search', 'hash'].includes(p)) problems.push(`${at(n)}: uses location.${p}`);
        // Page scripts: no reading by a built name (obj['sub' + 'mit']), and no
        // browser globals reached as properties (globalThis.fetch, window.history).
        if (page && n.computed && n.property.type !== 'Literal' && !okComputedRead(n)) problems.push(`${at(n)}: reads a property by a computed name`);
        if (page && p && PAGE_BANNED_REFLECTION.has(p)) problems.push(`${at(n)}: uses .${p}`);
        if (page && p === 'dispatchEvent') {
          const parent = ancestors[ancestors.length - 2];
          if (!(parent?.type === 'CallExpression' && parent.callee === n)) problems.push(`${at(n)}: uses dispatchEvent other than as a direct call`);
        }
        if (page && p === 'defineProperty') {
          const call = ancestors[ancestors.length - 2];
          const ok = call?.type === 'CallExpression' && call.callee === n && chain(n) === 'Object.defineProperty' && call.arguments[0]?.name === 'globalThis' && call.arguments[1]?.name === 'KEY' && call.arguments[2]?.type === 'ObjectExpression' && call.arguments[2].properties.length === 1 && call.arguments[2].properties[0].key?.name === 'value';
          if (!ok) problems.push(`${at(n)}: uses Object.defineProperty other than for Hopcart's namespace`);
        }
        // Extension pages: no reaching globals or chrome by a built name, or chrome as a property.
        const isNamespace = n.object.type === 'Identifier' && n.object.name === 'globalThis' && n.property.type === 'CallExpression' && chain(n.property.callee) === 'Symbol.for' && isStr(n.property.arguments[0]) && n.property.arguments[0].value === 'hopcart.page-helpers';
        if (!page && n.computed && n.property.type !== 'Literal' && n.object.type === 'Identifier' && GLOBAL_OBJECTS.has(n.object.name) && !isNamespace) problems.push(`${at(n)}: reads ${n.object.name}[...] by a computed name`);
        if (!page && (p === 'chrome' || p === 'browser')) problems.push(`${at(n)}: reaches ${p} as a property (use chrome.* directly)`);
        if (page && n.computed && isStr(n.property) && (bannedMembers.has(n.property.value) || BANNED_GLOBAL_MEMBERS_PAGE.has(n.property.value))) problems.push(`${at(n)}: uses ['${n.property.value}']`);
        if (page && p && BANNED_GLOBAL_MEMBERS_PAGE.has(p)) problems.push(`${at(n)}: uses .${p}`);
        // Extension pages: fetch only as the plain function, chrome.* only by plain names.
        if (!page && p === 'fetch') problems.push(`${at(n)}: uses .fetch (only plain fetch in lib/ai.js)`);
        if (!page && n.computed && rootOf(n) === 'chrome') problems.push(`${at(n)}: reaches chrome.* by a computed name`);
        // chrome.* in extension pages: allowlisted APIs and members only.
        if (!page) {
          const c = chain(n);
          if (c && c.startsWith('chrome.')) {
            const parts = c.split('.');
            if (parts.length >= 2 && !CHROME_API[parts[1]]) problems.push(`${at(n)}: uses chrome.${parts[1]}`);
            if (parts.length >= 3 && CHROME_API[parts[1]] && !CHROME_API[parts[1]].includes(parts[2])) problems.push(`${at(n)}: uses chrome.${parts[1]}.${parts[2]}`);
          }
        }
        break;
      }
      case 'Property': {
        if (!n.computed && ((n.key.type === 'Identifier' && BANNED_KEYS_ALL.has(n.key.name)) || (isStr(n.key) && BANNED_KEYS_ALL.has(n.key.value)))) problems.push(`${at(n)}: sets ${n.key.name || n.key.value}`);
        const key = n.computed ? null : n.key.name || n.key.value;
        if (key && URL_PROPS.has(key) && !(isStr(n.value) && isLocalPath(n.value.value))) {
          problems.push(`${at(n)}: sets ${key} to something other than a file in the extension`);
        }
        if (key === 'style' && !(isStr(n.value) && !hasUrlText(n.value.value))) problems.push(`${at(n)}: sets style to something other than fixed text`);
        break;
      }
      case 'WithStatement':
        problems.push(`${at(n)}: uses a with statement`);
        break;
      case 'ObjectExpression':
        // { ['sr' + 'c']: url } — keys must be plain names (checked against the rules above)
        for (const prop of n.properties) {
          if (prop.type === 'Property' && prop.computed && !(prop.key.type === 'Literal')) problems.push(`${at(prop)}: sets a property by a computed name`);
        }
        break;
      case 'ObjectPattern':
        // const { requestSubmit: rs } = form  /  const { [k]: x } = obj
        for (const prop of n.properties) {
          if (prop.type !== 'Property') continue;
          const key = prop.computed ? null : prop.key.name || prop.key.value;
          if (prop.computed && page) problems.push(`${at(prop)}: destructures by a computed name`);
          if (key && (bannedMembers.has(key) || (page && BANNED_GLOBAL_MEMBERS_PAGE.has(key)) || ['fetch', 'chrome', 'browser'].includes(key))) problems.push(`${at(prop)}: takes .${key} out by destructuring`);
          if (prop.computed && !page) problems.push(`${at(prop)}: destructures by a computed name`);
        }
        break;
      case 'CallExpression': {
        if (dynamicComputed(n.callee)) problems.push(`${at(n)}: calls a method by a computed name`);
        const callee = chain(n.callee) || '';
        if ((callee === 'setTimeout' || callee === 'setInterval') && n.arguments[0] && n.arguments[0].type !== 'ArrowFunctionExpression' && n.arguments[0].type !== 'FunctionExpression' && n.arguments[0].type !== 'Identifier') problems.push(`${at(n)}: ${callee} with code text`);
        if (callee.endsWith('.executeScript')) {
          const fn = ancestors.slice(0, -1).reverse().find((a) => a.type === 'FunctionDeclaration');
          if (rel !== 'sidepanel.js' || fn?.id?.name !== 'runInTab') problems.push(`${at(n)}: executeScript outside runInTab`);
        }
        if (page && propName(n.callee) === 'dispatchEvent') {
          const a = n.arguments[0];
          if (!(a && a.type === 'NewExpression' && a.callee.name === 'Event' && isStr(a.arguments[0]) && ['input', 'change'].includes(a.arguments[0].value))) problems.push(`${at(n)}: dispatches an event other than input/change`);
        }
        if (page && propName(n.callee) === 'setAttribute' && !(isStr(n.arguments[0]) && PAGE_ATTRS_ALLOWED.test(n.arguments[0].value))) problems.push(`${at(n)}: sets a page attribute that isn't allowed`);
        if (page && (propName(n.callee) === 'createElement' || propName(n.callee) === 'createElementNS') && !(isStr(n.arguments[0]) && PAGE_ELEMENTS.has(n.arguments[0].value))) problems.push(`${at(n)}: creates an element that isn't allowed`);
        if (!page && propName(n.callee) === 'setAttribute') {
          const a = n.arguments[0];
          if (isStr(a) && URL_PROPS.has(a.value) && !(isStr(n.arguments[1]) && isLocalPath(n.arguments[1].value))) problems.push(`${at(n)}: sets ${a.value} to something other than a file in the extension`);
          if (!isStr(a) && rel !== 'lib/ui.js') problems.push(`${at(n)}: sets an attribute by a computed name`);
        }
        if (page && propName(n.callee) === 'removeAttribute' && !(isStr(n.arguments[0]) && /^data-hopcart-[a-z-]+$/.test(n.arguments[0].value))) problems.push(`${at(n)}: removes a page attribute that isn't Hopcart's`);
        if (page && callee === 'Object.getOwnPropertyDescriptor' && !(isStr(n.arguments[1]) && n.arguments[1].value === 'value')) problems.push(`${at(n)}: reads a property descriptor other than value`);
        if (callee === 'fetch' || callee === 'fetchFn') {
          fetchCount += 1;
          checkFetch(rel, n, ancestors, problems, at);
        }
        break;
      }
      case 'NewExpression':
        if (page && n.callee.type === 'Identifier' && n.callee.name === 'Event' && !(isStr(n.arguments[0]) && ['input', 'change'].includes(n.arguments[0].value))) problems.push(`${at(n)}: creates an event other than input/change`);
        if (page && dynamicComputed(n.callee)) problems.push(`${at(n)}: constructs by a computed name`);
        break;
      case 'AssignmentExpression': {
        const l = n.left;
        if (page && dynamicComputed(l)) problems.push(`${at(n)}: assigns to a computed property`);
        const c = l.type === 'MemberExpression' ? chain(l) || '' : l.type === 'Identifier' ? l.name : '';
        if (page && (c === 'location' || /(^|\.)location(\.href)?$/.test(c))) problems.push(`${at(n)}: navigates the page`);
        if (l.type === 'MemberExpression' && URL_PROPS.has(propName(l) || '')) problems.push(`${at(n)}: sets .${propName(l)}`);
        if (l.type === 'MemberExpression' && propName(l) === 'style') problems.push(`${at(n)}: replaces an element's style`);
        if (l.type === 'MemberExpression' && l.object.type === 'MemberExpression' && propName(l.object) === 'style') {
          const prop = propName(l);
          const r = n.right;
          const literalOk = isStr(r) && !hasUrlText(r.value);
          const restoreOk = page && r.type === 'MemberExpression' && r.object.type === 'Identifier' && r.object.name === 'prev';
          if (page && !STYLE_PROPS_PAGE.has(prop || '')) problems.push(`${at(n)}: sets style.${prop}`);
          else if (!(literalOk || (restoreOk && prop !== 'cssText'))) problems.push(`${at(n)}: sets style.${prop} to something other than fixed text`);
        }
        if (page && l.type === 'MemberExpression' && (propName(l) === 'textContent' || propName(l) === 'innerText') && l.object.type === 'Identifier' && ctx.styleVars?.has(l.object.name)) {
          const r = n.right;
          const fixed = (isStr(r) && !hasUrlText(r.value)) || (r.type === 'TemplateLiteral' && !r.expressions.length && !hasUrlText(r.quasis.map((q) => q.value.cooked).join('')));
          if (!fixed) problems.push(`${at(n)}: sets a <style> element's text to something other than fixed text`);
        }
        if (!page && l.type === 'MemberExpression' && rootOf(l) === 'chrome') problems.push(`${at(n)}: changes chrome.*`);
        break;
      }
      case 'ImportExpression':
        problems.push(`${at(n)}: imports code at run time`);
        break;
      case 'ImportDeclaration':
        if (page) problems.push(`${at(n)}: page scripts can't import`);
        else if (!/^\.\.?\//.test(n.source.value)) problems.push(`${at(n)}: imports from outside the extension (${n.source.value})`);
        break;
      default:
        break;
    }
  });

  // URLs written in the code: page scripts may contain none; extension
  // pages only the AI services' addresses.
  for (const { value, node } of stringsIn(ast)) {
    if (hasUrlText(value)) problems.push(`${at(node)}: contains CSS that can load an address (url() or @import)`);
    const urls = String(value).match(/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s'"`]*/gi) || [];
    for (const u of urls) {
      if (page) problems.push(`${at(node)}: contains a web address (${u})`);
      else if (!NOT_REQUESTS.has(value) && !AI_URL_PREFIXES.some((pre) => u.startsWith(pre))) problems.push(`${at(node)}: contains an unexpected web address (${u})`);
    }
  }

  if (rel === 'content/formfill.js' && fetchCount) problems.push(`${rel}: makes network requests`);
  if (rel === 'content/extract.js' && fetchCount > 1) problems.push(`${rel}: more network requests than expected`);
  if (!page && fetchCount && rel !== 'lib/ai.js') problems.push(`${rel}: makes network requests (only lib/ai.js may)`);

  if (rel === 'sidepanel.js') checkPanel(ast, src, problems, at);
  if (rel === 'lib/flags.js') ctx.flags = ast;
}

/**
 * chrome.* must be used directly: called (chrome.tabs.query(...)), checked with
 * typeof, or read as a storage area. Never stored in a variable, passed along
 * or returned, so a call can't hide behind another name.
 */
function checkChromeUse(id, ancestors, problems, at) {
  let i = ancestors.length - 1; // ancestors[i] === id
  let top = id;
  while (i > 0) {
    const p = ancestors[i - 1];
    if (p.type === 'MemberExpression' && p.object === top) {
      top = p;
      i -= 1;
    } else if (p.type === 'ChainExpression') {
      top = p;
      i -= 1;
    } else break;
  }
  const parent = ancestors[i - 1];
  const c = chain(top.type === 'ChainExpression' ? top.expression : top) || '';
  if (parent?.type === 'CallExpression' && parent.callee === top) return;
  if (parent?.type === 'UnaryExpression' && parent.operator === 'typeof') return;
  if (parent?.type === 'AssignmentPattern' && parent.right === top && /^chrome\.storage\.(local|session)$/.test(c)) return;
  problems.push(`${at(id)}: uses ${c || 'chrome'} indirectly (only direct calls are allowed)`);
}

function checkFetch(rel, n, ancestors, problems, at) {
  const a0 = n.arguments[0];
  if (rel === 'content/extract.js') {
    // Exactly: fetch(new URL(`/products/${...}.js`, location.origin), { ...no method... })
    const ok =
      a0?.type === 'NewExpression' &&
      a0.callee.name === 'URL' &&
      a0.arguments[0]?.type === 'TemplateLiteral' &&
      a0.arguments[0].quasis[0].value.cooked === '/products/' &&
      a0.arguments[0].quasis.at(-1).value.cooked === '.js' &&
      chain(a0.arguments[1] || {}) === 'location.origin';
    const opts = n.arguments[1];
    const hasMethod = opts?.type === 'ObjectExpression' && opts.properties.some((p) => (p.key?.name || p.key?.value) === 'method' || p.type === 'SpreadElement');
    if (!ok || hasMethod || opts?.type !== 'ObjectExpression') problems.push(`${at(n)}: fetch is not the same-store product read`);
    return;
  }
  if (rel !== 'lib/ai.js') return; // reported by the count check
  if (chain(n.callee) === 'fetch') {
    // Only the default: fetchFn = (...a) => fetch(...a)
    const arrow = ancestors[ancestors.length - 2];
    const assign = ancestors[ancestors.length - 3];
    const ok = arrow?.type === 'ArrowFunctionExpression' && assign?.type === 'AssignmentPattern' && assign.left.name === 'fetchFn' && n.arguments.length === 1 && n.arguments[0].type === 'SpreadElement';
    if (!ok) problems.push(`${at(n)}: calls fetch directly`);
    return;
  }
  let prefix = null;
  if (isStr(a0)) prefix = a0.value;
  else if (a0?.type === 'TemplateLiteral') prefix = a0.quasis[0].value.cooked;
  if (prefix == null || !AI_URL_PREFIXES.some((pre) => prefix.startsWith(pre))) problems.push(`${at(n)}: network request to an address that isn't an AI service`);
}

function checkPanel(ast, src, problems, at) {
  let pageObj = null;
  walk.full(ast, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.name === 'PAGE') pageObj = n.init;
  });
  if (!pageObj || pageObj.type !== 'ObjectExpression') {
    problems.push('sidepanel.js: the PAGE table of page calls is missing');
  } else {
    const seen = new Set();
    for (const p of pageObj.properties) {
      const name = p.key?.name;
      seen.add(name);
      const text = squash(src.slice(p.value.start, p.value.end));
      if (!PAGE_CALLS[name] || text !== squash(PAGE_CALLS[name])) problems.push(`${at(p)}: unexpected page call PAGE.${name}`);
    }
    if (seen.size !== Object.keys(PAGE_CALLS).length) problems.push('sidepanel.js: PAGE table has the wrong number of calls');
  }
  // runInTab itself: exactly two executeScript calls, shaped
  //   executeScript({ target, files: [file] })  and  executeScript({ target, func, args })
  let fnNode = null;
  walk.full(ast, (n) => {
    if (n.type === 'FunctionDeclaration' && n.id?.name === 'runInTab') fnNode = n;
  });
  if (!fnNode) problems.push('sidepanel.js: runInTab is missing');
  else {
    const shapes = [];
    walk.full(fnNode, (n) => {
      if (n.type === 'CallExpression' && (chain(n.callee) || '').endsWith('.executeScript')) {
        const o = n.arguments[0];
        const keys = o?.type === 'ObjectExpression' ? o.properties.map((p) => (p.type === 'Property' && !p.computed ? `${p.key.name}${p.shorthand ? '' : `:${squash(src.slice(p.value.start, p.value.end))}`}` : '?')) : ['?'];
        shapes.push(keys.join(','));
      }
    });
    if (JSON.stringify(shapes) !== JSON.stringify(['target,files:[file]', 'target,func,args'])) problems.push(`sidepanel.js: runInTab's executeScript calls changed (${shapes.join(' | ')})`);
  }
  let calls = 0;
  walk.full(ast, (n) => {
    if (n.type === 'CallExpression' && chain(n.callee) === 'runInTab') {
      calls += 1;
      const [, file, fn] = n.arguments;
      const name = fn && fn.type === 'MemberExpression' && fn.object.name === 'PAGE' ? propName(fn) : null;
      if (!isStr(file) || !PAGE_FILES.includes(file.value)) problems.push(`${at(n)}: injects an unexpected file`);
      if (!name || !PAGE_CALLS[name]) problems.push(`${at(n)}: runs something other than a PAGE call`);
      else if (isStr(file) && PAGE_CALL_FILE[name] !== file.value) problems.push(`${at(n)}: PAGE.${name} with the wrong helper file`);
    }
    if (n.type === 'ObjectExpression' && n.properties.some((p) => p.key?.name === 'documentIds' || p.key?.name === 'tabId') && n.properties.some((p) => p.key?.name === 'documentIds')) {
      for (const p of n.properties) if (!['tabId', 'documentIds'].includes(p.key?.name)) problems.push(`${at(n)}: unexpected injection target key ${p.key?.name}`);
    }
  });
  if (!calls) problems.push('sidepanel.js: no page calls found (scan is out of date)');
}

function checkManifest(dir, problems, { testBuild }) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const allowedPerms = new Set(['storage', 'sidePanel', 'activeTab', 'scripting', 'contextMenus']);
  for (const p of m.permissions || []) if (!allowedPerms.has(p)) problems.push(`manifest: unexpected permission ${p}`);
  if (m.optional_permissions && m.optional_permissions.length) problems.push('manifest: asks for optional permissions');
  for (const k of ['content_scripts', 'web_accessible_resources', 'externally_connectable', 'sandbox', 'chrome_url_overrides', 'devtools_page', 'declarative_net_request', 'oauth2', 'options_page', 'options_ui', 'update_url', 'host_permissions']) {
    if (k === 'host_permissions' && testBuild) continue;
    if (m[k]) problems.push(`manifest: has ${k}`);
  }
  if (testBuild && m.host_permissions && !m.host_permissions.every((h) => /^http:\/\/(127\.0\.0\.1|\*\.test)\/\*$/.test(h))) problems.push('manifest: test build host access is too broad');
  if (JSON.stringify(m.optional_host_permissions) !== JSON.stringify(['https://*/*'])) problems.push('manifest: unexpected optional host permissions');
  const csp = m.content_security_policy || {};
  if (Object.keys(csp).some((k) => k !== 'extension_pages')) problems.push('manifest: extra content security policies');
  if (squash(csp.extension_pages || '') !== "script-src 'self'; object-src 'self'") problems.push('manifest: content security policy changed');
  if (m.background && (m.background.service_worker !== 'background.js' || m.background.scripts)) problems.push('manifest: unexpected background script');
  if ((m.description || '').length > 132) problems.push('manifest: description longer than 132 characters');
  if ((m.name || '').length > 75) problems.push('manifest: name longer than 75 characters');
}

function checkHtml(rel, src, problems) {
  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(src)) problems.push(`${rel}: inline script`);
  if (/<base\b/i.test(src)) problems.push(`${rel}: base tag`);
  if (/<(iframe|object|embed|frame)\b/i.test(src)) problems.push(`${rel}: embeds another page`);
  if (/\son[a-z]+\s*=/i.test(src)) problems.push(`${rel}: inline event handler`);
  if (/\s(src|href|srcset|action|data|poster|formaction)\s*=\s*["']?\s*(https?:|\/\/)/i.test(src)) problems.push(`${rel}: loads a remote resource`);
  if (/<script[^>]+src=["'](?!\.?\/?[a-z0-9_-]+\.js["'])/i.test(src)) problems.push(`${rel}: unexpected script`);
}

function checkCss(rel, src, problems) {
  if (/@import/i.test(src)) problems.push(`${rel}: @import`);
  for (const m of src.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) {
    const u = m[2].trim();
    if (!(u.startsWith('data:') || /^[a-z0-9_./-]+$/i.test(u)) || u.startsWith('//')) problems.push(`${rel}: loads ${u}`);
  }
  if (/(https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i.test(src.replace(/\/\*[\s\S]*?\*\//g, ''))) problems.push(`${rel}: contains a web address`);
}

/**
 * Scan an extension folder. opts.testBuild allows the test build's local
 * host access; opts.release also requires TEST_MODE to be false.
 */
export function scanExtension(dir, opts = {}) {
  const problems = [];
  const ctx = {};
  const files = listFiles(dir);
  for (const rel of files) {
    const src = fs.readFileSync(path.join(dir, rel), 'utf8');
    if (rel.endsWith('.js')) checkJs(rel, src, problems, ctx);
    else if (rel.endsWith('.html')) checkHtml(rel, src, problems);
    else if (rel.endsWith('.css')) checkCss(rel, src, problems);
    else if (!/^(manifest\.json|icons\/icon(16|32|48|128)\.png)$/.test(rel)) problems.push(`${rel}: unexpected file in the extension`);
  }
  for (const f of PAGE_FILES) if (!files.includes(f)) problems.push(`${f}: missing`);
  checkManifest(dir, problems, { testBuild: !!opts.testBuild });
  if (opts.release) {
    let ok = false;
    if (ctx.flags) {
      walk.full(ctx.flags, (n) => {
        if (n.type === 'VariableDeclarator' && n.id.name === 'TEST_MODE' && n.init?.type === 'Literal' && n.init.value === false) ok = true;
      });
    }
    if (!ok) problems.push('lib/flags.js: TEST_MODE must be false in a release build');
  }
  return problems;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const dir = path.resolve(process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'extension'));
  const problems = scanExtension(dir, { release: true });
  if (problems.length) {
    console.error('Safety scan FAILED:');
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log(`Safety scan passed (${dir}).`);
}
