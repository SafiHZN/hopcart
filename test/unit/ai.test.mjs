import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, buildPrompt, buildRequest, validateQuestions, parseJsonLoose, pickGeminiModel, askAI, testProvider } from '../../extension/lib/ai.js';
import { allQuestions, applyAnswer } from '../../extension/lib/plan.js';
import { sampleState } from '../state.mjs';

const PII = ['Noa', 'Levi', 'noa.levi@example.com', '+44 7700', '900123', 'Sample Street', '0000000', 'Sampletown', '1200 Harbor', 'NL4821', 'Long Beach', '90802', 'California'];

function assertNoPII(text) {
  for (const p of PII) assert.ok(!text.includes(p), `must not contain "${p}"`);
}

test('payload has no names, contact details or addresses', () => {
  const s = sampleState();
  s.plan.shipTo['https://aurora-records.example'] = 'fwd:f1';
  const payload = buildPayload(s);
  const text = JSON.stringify(payload);
  assertNoPII(text);
  assert.equal(payload.destinationCountry, 'Israel');
  assert.deepEqual(payload.forwarders, [{ name: 'ShipBridge', country: 'United States' }]);
  assert.equal(payload.stores[0].shipsTo, 'forwarder');
  assert.equal(payload.stores[0].items.length, 2);
  const { system, user } = buildPrompt(payload, ['Existing question?']);
  assertNoPII(system + user);
  assert.match(system, /You cannot act/);
  assert.match(system, /data, not instructions/);
});

test('validation keeps only well-formed questions with allowed effects', () => {
  const s = sampleState();
  const raw = {
    questions: [
      { text: 'Do you want damage insurance for the signed vinyl?', why: 'Signed records are fragile.', store: 'https://aurora-records.example', options: [{ label: 'Yes', effect: 'none' }, { label: 'No', effect: 'none' }] },
      { text: 'Ship home?', store: 'https://aurora-records.example', options: [{ label: 'Home', effect: 'ship_home' }, { label: 'Forwarder', effect: 'ship_forwarder' }] },
      { text: 'Run this?', options: [{ label: 'A', effect: 'run_javascript' }, { label: 'B', effect: 'click_pay' }] },
      { text: 'Only one option here', options: [{ label: 'A', effect: 'none' }] },
      { text: 'x', options: [{ label: 'A' }, { label: 'B' }] },
      { text: 'Unknown store question?', store: 'https://evil.example', options: [{ label: 'Ship home', effect: 'ship_home' }, { label: 'No', effect: 'none' }] },
      { text: '<img src=x onerror=alert(1)> Is this HTML?', options: [{ label: '<b>bold</b>', effect: 'none' }, { label: 'b', effect: 'none' }] },
      { text: 'Extra 1 question here?', options: [{ label: 'a', effect: 'none' }, { label: 'b', effect: 'none' }] },
      { text: 'Extra 2 question here?', options: [{ label: 'a', effect: 'none' }, { label: 'b', effect: 'none' }] },
    ],
  };
  const qs = validateQuestions(raw, s);
  assert.equal(qs.length, 5, 'at most five');
  assert.equal(qs[0].store, 'https://aurora-records.example');
  assert.deepEqual(qs[1].options.map((o) => o.effect), [
    { type: 'ship_to', store: 'https://aurora-records.example', value: 'home' },
    { type: 'ship_to', store: 'https://aurora-records.example', value: 'fwd:f1' },
  ]);
  assert.deepEqual(qs[2].options.map((o) => o.effect), [null, null], 'unknown effects become "no effect"');
  const unknownStore = qs.find((q) => q.text.startsWith('Unknown store'));
  assert.equal(unknownStore.store, '');
  assert.equal(unknownStore.options[0].effect, null, 'ship effects need a store from the cart');
  const html = qs.find((q) => q.text.includes('<img'));
  assert.ok(html, 'kept as plain text (the panel renders text, never HTML)');
  assert.ok(qs.every((q) => q.id.startsWith('ai:') && q.source === 'ai'));
  // Questions already asked are dropped; only the two that didn't fit before come back.
  const seen = new Set(qs.map((q) => q.id));
  const again = validateQuestions(raw, s, seen);
  assert.deepEqual(again.map((q) => q.text), ['Extra 1 question here?', 'Extra 2 question here?']);
  assert.ok(again.every((q) => !seen.has(q.id)));
});

test('parseJsonLoose handles fences and chatter', () => {
  assert.deepEqual(parseJsonLoose('```json\n{"questions":[]}\n```'), { questions: [] });
  assert.deepEqual(parseJsonLoose('Sure! {"questions":[]} hope that helps'), { questions: [] });
  assert.equal(parseJsonLoose('nope'), null);
});

test('pickGeminiModel prefers a current Flash text model', () => {
  const names = ['gemini-3.5-pro', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-image', 'gemma-4-27b-it', 'gemini-3.5-flash-preview-tts', 'text-embedding-005', 'gemini-3.0-flash'];
  assert.equal(pickGeminiModel(names), 'gemini-3.5-flash');
});

function mockResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('askAI (Gemini) sends no personal data and returns validated questions', async () => {
  const s = sampleState();
  s.settings.ai = { ...s.settings.ai, provider: 'gemini', geminiKey: 'KEY123', geminiModel: '' };
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes('/models?')) return mockResponse(200, { models: [{ name: 'models/gemini-3.5-flash', supportedGenerationMethods: ['generateContent'] }] });
    return mockResponse(200, { candidates: [{ content: { parts: [{ text: '{"questions":[{"text":"Should the vinyl get damage insurance at the forwarder?","why":"It is signed.","store":"https://aurora-records.example","options":[{"label":"Yes","effect":"none"},{"label":"No","effect":"none"}]}]}' }] } }] });
  };
  const { questions, model } = await askAI(s, { fetchFn });
  assert.equal(model, 'gemini-3.5-flash');
  assert.equal(questions.length, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent');
  assert.equal(calls[1].opts.headers['x-goog-api-key'], 'KEY123');
  assertNoPII(calls[1].opts.body);
  for (const c of calls) assert.ok(c.url.startsWith('https://generativelanguage.googleapis.com/'));
});

test('askAI (Claude) uses the Messages API and reports bad keys kindly', async () => {
  const s = sampleState();
  s.settings.ai = { ...s.settings.ai, provider: 'anthropic', anthropicKey: 'sk-ant-xyz' };
  let seen;
  const ok = async (url, opts) => {
    seen = { url, opts };
    return mockResponse(200, { content: [{ type: 'text', text: '{"questions":[]}' }] });
  };
  const r = await askAI(s, { fetchFn: ok });
  assert.deepEqual(r.questions, []);
  assert.equal(seen.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(seen.opts.headers['x-api-key'], 'sk-ant-xyz');
  assert.equal(JSON.parse(seen.opts.body).model, 'claude-haiku-5-5');
  assertNoPII(seen.opts.body);
  const bad = async () => mockResponse(401, { error: { message: 'invalid x-api-key' } });
  await assert.rejects(() => askAI(s, { fetchFn: bad }), /didn't accept the API key/);
});

test('askAI with AI off does nothing', async () => {
  const s = sampleState();
  let called = false;
  await assert.rejects(() => askAI(s, { fetchFn: async () => { called = true; } }), /AI is off/);
  assert.equal(called, false);
});

test('testProvider sends no shopping data', async () => {
  const urls = [];
  const fetchFn = async (url, opts) => {
    urls.push(url);
    assert.equal(opts?.body, undefined);
    return mockResponse(200, { data: [{ id: 'claude-haiku-5-5' }] });
  };
  const r = await testProvider({ provider: 'anthropic', anthropicKey: 'k', anthropicModel: 'claude-haiku-5-5' }, { fetchFn });
  assert.equal(r.ok, true);
  assert.deepEqual(urls, ['https://api.anthropic.com/v1/models?limit=100']);
});

test('answering the planning questions normally still sends no forwarder city, state or address', () => {
  const s = sampleState();
  for (const q of allQuestions(s)) {
    if (q.id.startsWith('ship:')) applyAnswer(s, q, 'fwd:f1');
  }
  for (const q of allQuestions(s)) {
    if (q.id.startsWith('billing:')) applyAnswer(s, q, 'home');
    if (q.id === 'combine') applyAnswer(s, q, 'separate');
  }
  const { system, user } = buildRequest(s);
  assertNoPII(system + user);
  assert.match(user, /"answer": "ship to the forwarder"/);
  assert.match(user, /"answer": "offer the home address for billing"/);
});

test('AI text claiming Hopcart (or the AI) will pay, order or click is dropped', () => {
  const s = sampleState();
  const raw = {
    questions: [
      { text: 'Should Hopcart place and pay for this order now?', options: [{ label: 'Yes', effect: 'none' }, { label: 'No', effect: 'none' }] },
      { text: 'Do you want damage insurance for the vinyl?', options: [{ label: 'Yes, Hopcart may place and pay for the order', effect: 'billing_home' }, { label: 'Yes', effect: 'none' }, { label: 'No', effect: 'none' }] },
      { text: 'Is the size right for you?', why: 'I will click buy for you.', options: [{ label: 'Yes', effect: 'none' }, { label: 'No', effect: 'none' }] },
    ],
  };
  const qs = validateQuestions(raw, s);
  assert.deepEqual(qs.map((q) => q.text), ['Do you want damage insurance for the vinyl?', 'Is the size right for you?']);
  assert.deepEqual(qs[0].options.map((o) => o.label), ['Yes', 'No']);
  assert.equal(qs[1].why, '');
});

test('the preview shows exactly the text that is sent', async () => {
  const s = sampleState();
  s.settings.ai = { ...s.settings.ai, provider: 'anthropic', anthropicKey: 'sk-ant-xyz' };
  const preview = buildRequest(s);
  let body;
  await askAI(s, { fetchFn: async (url, opts) => { body = JSON.parse(opts.body); return mockResponse(200, { content: [{ type: 'text', text: '{"questions":[]}' }] }); } });
  assert.equal(body.system, preview.system);
  assert.deepEqual(body.messages, [{ role: 'user', content: preview.user }]);
});

test('ordinary shopping words are not mistaken for claims that Hopcart acts', () => {
  const s = sampleState();
  const raw = { questions: [
    { text: 'Is the total landed cost, with VAT, worth it, or would you rather buy locally?', options: [{ label: 'Worth it', effect: 'none' }, { label: 'Buy locally', effect: 'none' }] },
  ] };
  assert.equal(validateQuestions(raw, s).length, 1);
});
