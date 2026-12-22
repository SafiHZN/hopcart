// Tiny DOM helpers. All text goes in through textContent / text nodes, never
// innerHTML, so nothing from a web page or an AI can become HTML or script.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let pendingValue;
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'value') pendingValue = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'readOnly' || k === 'open') el[k] = !!v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  if (pendingValue !== undefined) el.value = String(pendingValue);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
}

let fieldCounter = 0;

export function inputRow({ label, value = '', type = 'text', placeholder = '', hint = '', autocomplete = 'off', maxlength = 200, min, max, step, required = false }) {
  const id = `f${(fieldCounter += 1)}`;
  const input = h('input', { id, type, value, placeholder, autocomplete, maxlength: type === 'number' || type === 'date' ? null : maxlength, min, max, step, required, spellcheck: 'false' });
  const row = h('div', { class: 'row' }, h('label', { for: id, text: label }), input, hint ? h('p', { class: 'hint', text: hint }) : null);
  return { row, input };
}

export function textareaRow({ label, value = '', placeholder = '', hint = '', maxlength = 300 }) {
  const id = `f${(fieldCounter += 1)}`;
  const input = h('textarea', { id, placeholder, maxlength, rows: 2, value });
  const row = h('div', { class: 'row' }, h('label', { for: id, text: label }), input, hint ? h('p', { class: 'hint', text: hint }) : null);
  return { row, input };
}

export function selectRow({ label, value = '', options = [], hint = '' }) {
  const id = `f${(fieldCounter += 1)}`;
  const select = h(
    'select',
    { id, value },
    options.map((o) => h('option', { value: o.value, text: o.text }))
  );
  const row = h('div', { class: 'row' }, h('label', { for: id, text: label }), select, hint ? h('p', { class: 'hint', text: hint }) : null);
  return { row, input: select };
}

export function btn(text, onClick, { kind = 'secondary', disabled = false, title = '', small = false } = {}) {
  return h('button', { type: 'button', class: `btn ${kind}${small ? ' small' : ''}`, disabled, title: title || null, onClick }, text);
}

const ICONS = {
  shield: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Zm-1.2 13.6-3.4-3.4 1.4-1.4 2 2 4.6-4.6 1.4 1.4-6 6Z',
  check: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z',
  info: 'M11 7h2v2h-2V7Zm0 4h2v6h-2v-6Zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z',
  warn: 'M1 21h22L12 2 1 21Zm12-3h-2v-2h2v2Zm0-4h-2v-4h2v4Z',
  you: 'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-4.4 0-8 2.2-8 5v3h16v-3c0-2.8-3.6-5-8-5Z',
  lock: 'M17 8h-1V6a4 4 0 1 0-8 0v2H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2Zm-7-2a2 2 0 1 1 4 0v2h-4V6Z',
  no: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 0 1 6.3 12.9L7.1 5.7A8 8 0 0 1 12 4Zm0 16a8 8 0 0 1-6.3-12.9l11.2 11.2A8 8 0 0 1 12 20Z',
};

export function icon(name, cls = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.info);
  p.setAttribute('fill', 'currentColor');
  svg.append(p);
  return svg;
}

/** A line with a status icon: level = ok | warn | info | you */
export function statusLine(level, text) {
  const name = level === 'ok' ? 'check' : level === 'warn' ? 'warn' : level === 'you' ? 'you' : 'info';
  return h('li', { class: `status ${level}` }, icon(name), h('span', { text }));
}
