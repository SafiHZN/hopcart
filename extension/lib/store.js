// Everything Hopcart remembers lives in chrome.storage.local on this computer.
// There is no Hopcart server and no sync.

import { clampStr } from './util.js';

export const SCHEMA = 1;

export function defaultState() {
  return {
    schema: SCHEMA,
    onboarded: false,
    profile: { firstName: '', lastName: '', email: '', phone: '' },
    home: { line1: '', line2: '', city: '', region: '', postal: '', country: '' },
    forwarders: [],
    settings: {
      country: '', // destination country for customs (ISO code)
      dutyFreeLimit: null, // number, in dutyFreeCurrency
      dutyFreeCurrency: 'USD',
      customsNote: '',
      deadline: '', // YYYY-MM-DD
      ai: {
        provider: 'none', // none | builtin | gemini | anthropic
        geminiKey: '',
        geminiModel: '',
        anthropicKey: '',
        anthropicModel: 'claude-haiku-5-5',
        confirmEachSend: true,
      },
    },
    cart: [],
    plan: { answers: {}, shipTo: {}, billing: {}, combine: '', aiQuestions: [], aiAt: 0, picker: {} },
    orders: [],
    activity: [],
  };
}

export const STATE_KEYS = Object.keys(defaultState());

function isPlainObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

/** Fill in any missing fields from defaults (handles older saved data). */
export function mergeDefaults(raw) {
  const d = defaultState();
  const out = {};
  for (const key of STATE_KEYS) {
    const v = raw ? raw[key] : undefined;
    if (v === undefined) out[key] = d[key];
    else if (isPlainObject(d[key])) out[key] = isPlainObject(v) ? { ...d[key], ...v } : d[key];
    else if (Array.isArray(d[key])) out[key] = Array.isArray(v) ? v : d[key];
    else out[key] = typeof v === typeof d[key] ? v : d[key];
  }
  out.settings.ai = { ...d.settings.ai, ...(isPlainObject(raw?.settings?.ai) ? raw.settings.ai : {}) };
  for (const k of ['profile', 'home']) {
    for (const f of Object.keys(d[k])) if (typeof out[k][f] !== 'string') out[k][f] = '';
  }
  for (const k of ['answers', 'shipTo', 'billing', 'picker']) {
    if (!isPlainObject(out.plan[k])) out.plan[k] = {};
  }
  if (!Array.isArray(out.plan.aiQuestions)) out.plan.aiQuestions = [];
  return out;
}

export async function loadState(storage = chrome.storage.local) {
  const raw = await storage.get(STATE_KEYS);
  return mergeDefaults(raw);
}

export async function saveKeys(state, keys, storage = chrome.storage.local) {
  const patch = {};
  for (const k of keys) patch[k] = state[k];
  await storage.set(patch);
}

export async function wipeAll() {
  await chrome.storage.local.clear();
  try {
    await chrome.storage.session.clear();
  } catch {
    /* session storage may be unavailable */
  }
}

const MAX_ACTIVITY = 300;

/** Add a plain-language line to the Activity log (newest first). */
export function logActivity(state, kind, text, origin = '') {
  const id = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const entry = { id, ts: Date.now(), kind, text: clampStr(text, 400), origin: origin || '' };
  state.activity.unshift(entry);
  if (state.activity.length > MAX_ACTIVITY) state.activity.length = MAX_ACTIVITY;
  return entry;
}

/**
 * Change the text of an Activity entry written earlier (e.g. "Filling…" -> "Filled…").
 * Looks the entry up by id in the current state, because the panel may have
 * reloaded its data (another window saved) since the entry was written.
 */
export function updateActivity(state, entry, text) {
  const target = (entry?.id && state?.activity?.find((e) => e.id === entry.id)) || entry;
  if (!target) return;
  target.text = clampStr(text, 400);
  delete target.pending;
}

/**
 * A "Filling…" entry that never got its result (the panel was closed while the
 * page was being filled) is rewritten so the log never looks unfinished.
 * Returns how many entries changed.
 */
export function closeStalePending(state, now = Date.now(), maxAge = 120000) {
  let n = 0;
  for (const e of state.activity || []) {
    if (typeof e.pending === 'string' && now - e.ts > maxAge) {
      e.text = clampStr(`${e.pending} The Hopcart panel closed before it finished, so check the page. Hopcart didn't click or submit anything.`, 400);
      delete e.pending;
      n++;
    }
  }
  return n;
}

/** A copy of the state that is safe to show or export: API keys masked. */
export function redactedForExport(state) {
  const copy = JSON.parse(JSON.stringify(state));
  const ai = copy.settings?.ai;
  if (ai) {
    if (ai.geminiKey) ai.geminiKey = `(saved, ends in ${ai.geminiKey.slice(-4)})`;
    if (ai.anthropicKey) ai.anthropicKey = `(saved, ends in ${ai.anthropicKey.slice(-4)})`;
  }
  return copy;
}
