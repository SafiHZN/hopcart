import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACTS } from '../../extension/lib/forwarder-facts.js';
import { FACTS as FAKE } from '../fixtures/forwarder-facts.js';
import { guessStoreCountry, routeFacts, pickerContext, planFees, compareForwarders, rateFor, feeText } from '../../extension/lib/picker.js';
import { buildLiveRequest, askLivePrices, validateLive, liveStatus, buildRequest } from '../../extension/lib/ai.js';
import { buildRuleQuestions } from '../../extension/lib/rules.js';
import { applyAnswer } from '../../extension/lib/plan.js';
import { mergeDefaults } from '../../extension/lib/store.js';
import { sampleState } from '../state.mjs';

const STORE = 'https://aurora-records.example';
const route = FAKE['US>IL'];
const names = (r) => r.rows.map((x) => x.f.name);

test('the shipping question always offers a way to get a forwarder', () => {
  const s = sampleState();
  s.forwarders = [];
  const q = buildRuleQuestions(s)[0];
  assert.deepEqual(q.options.map((o) => o.label), ['Yes, ship to my home in Israel', 'No, I need a forwarder', "Not sure yet, I'll check the store's shipping page"]);
  assert.doesNotMatch(q.why, /Settings/);
  s.plan.shipTo[STORE] = 'home';
  applyAnswer(s, q, 'need');
  assert.equal(s.plan.shipTo[STORE], undefined, 'it no longer ships home');
  assert.match(buildRequest(s).user, /needs a forwarder, not chosen yet/);
});

test('store country is a guess from the address, then the currency', () => {
  assert.equal(guessStoreCountry({ origin: 'https://shop.co.uk', currency: 'USD' }), 'GB');
  assert.equal(guessStoreCountry({ origin: 'https://laden.de', currency: 'EUR' }), 'DE');
  assert.equal(guessStoreCountry({ origin: 'https://brand.co', currency: 'USD' }), 'US');
  assert.equal(guessStoreCountry({ origin: 'https://brand.com', currency: 'EUR' }), '', 'the euro is used in many countries');
});

test('the cart decides packages, weight and value; your changes win', () => {
  const s = sampleState();
  let c = pickerContext(s, STORE);
  assert.deepEqual(c, { from: 'US', to: 'IL', kg: 1, packages: 1, items: 2, value: { amount: 71, currency: 'USD' } });
  s.cart.push({ id: 'i3', origin: 'https://other.example', title: 'Mug', price: 9, currency: 'USD', qty: 1, status: 'active' });
  assert.equal(pickerContext(s, STORE).packages, 2);
  s.plan.shipTo['https://other.example'] = 'home';
  assert.equal(pickerContext(s, STORE).packages, 1, 'a store that ships home is left out');
  s.plan.picker[STORE] = { from: 'GB', kg: 5 };
  c = pickerContext(s, STORE);
  assert.deepEqual([c.from, c.kg], ['GB', 5]);
});

test('one package: lowest full fees first; a published shipping price alone earns nothing', () => {
  const r = compareForwarders(route, { kg: 1, packages: 1 });
  assert.deepEqual(names(r), ['FakeFly', 'TestBox', 'MockSend'], 'MockSend hides its package fee');
  assert.equal(r.withShipping, false);
  assert.equal(r.reason, 'No fees for one package, the lowest here, with 10 days of free storage. Shipping is extra.');
});

test('several packages: only plans that combine, counting every fee', () => {
  const ctx = { kg: 1, packages: 2 };
  const r = compareForwarders(route, ctx);
  assert.deepEqual(names(r), ['TestBox', 'FakeFly', 'MockSend']);
  assert.equal(r.rows[0].fees.amount, 10); // 2 × $1 + 2 × $4
  assert.equal(r.rows[1].plan.name, 'Plus', "FakeFly's free plan can't combine");
  assert.match(r.reason, /^About \$10\.00 in fees for 2 packages combined into one box, the lowest here/);
});

test('shipping counts only when every forwarder publishes it', () => {
  const all = structuredClone(route);
  all.forwarders.forEach((f, i) => (f.rates = [{ maxKg: 2, amount: 30 - i * 10, currency: 'USD', service: 'x', days: '' }]));
  const r = compareForwarders(all, { kg: 1, packages: 1 });
  assert.equal(r.withShipping, true);
  assert.equal(r.rows[0].f.name, 'TestBox'); // $1 + $10 beats $0 + $30
  assert.equal(rateFor(all.forwarders[0], 5), null, 'no rate for a heavier box');
});

test('nothing is recommended when nothing can be compared', () => {
  const only = { forwarders: [route.forwarders[1]] };
  assert.equal(compareForwarders(only, { kg: 1, packages: 1 }).reason, '');
  assert.deepEqual(compareForwarders(null, { kg: 1, packages: 1 }).rows, []);
  assert.equal(routeFacts(FAKE, 'GB', 'IL'), null);
  assert.equal(routeFacts(FAKE, '', ''), null);
});

test('a combining fee that may be per box is shown as "up to"', () => {
  const p = { ...route.forwarders[2].plans[0], combineFee: { amount: 5, currency: 'USD' } };
  assert.equal(planFees(route.forwarders[2], p, { packages: 2 }).atMost, true);
  assert.equal(feeText(null), 'not published');
  assert.equal(feeText({ amount: 0, currency: 'USD' }), 'free');
});

test('built-in facts: every forwarder has sources, a check date and no invented blanks', () => {
  assert.ok(FACTS['US>IL'], 'US to Israel is there');
  for (const [key, r] of Object.entries(FACTS)) {
    assert.match(key, /^[A-Z]{2}>[A-Z]{2}$/);
    assert.match(r.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(r.forwarders.length >= 3);
    for (const f of r.forwarders) {
      assert.ok(f.name && f.site && f.sources.length && f.plans.length, f.id);
      for (const u of [f.site, ...f.sources.map((x) => x.url)]) assert.doesNotMatch(u, /^https?:|\s/, 'shown as text');
      for (const p of f.plans) for (const v of [f.signupFee, p.monthlyFee, p.perPackageFee, p.combineFee]) assert.ok(v === null || (Number.isFinite(v.amount) && v.currency), `${f.id} fee`);
      for (const x of f.rates) assert.ok(x.maxKg > 0 && x.amount > 0 && x.currency);
    }
  }
});

// ---------- live check ----------

const PRIVATE = ['Noa', 'Levi', 'noa.levi', '900123', 'Sample', '0000000', '1200 Harbor', 'NL4821', 'Long Beach', '90802', 'ShipBridge', 'Vinyl', 'aurora-records'];
const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
const answer = (over = {}) => JSON.stringify({ forwarders: [{ name: 'TestBox', site: 'https://www.testbox.example/', fees: '$1 per package', storage: '30 days', combining: 'yes', shipping: '$12', sources: ['https://testbox.example/fees/', 'https://made-up.example/x'], ...over }] });

test('live check sends countries, counts, weight and value, and nothing about you or your items', async () => {
  const s = sampleState();
  const req = buildLiveRequest(pickerContext(s, STORE), { provider: 'anthropic' });
  for (const p of PRIVATE) assert.ok(!(req.system + req.user).includes(p), p);
  assert.match(req.user, /"storeCountry": "United States"/);
  assert.match(req.user, /"destinationCountry": "Israel"/);
  let sent;
  await askLivePrices({ provider: 'anthropic', anthropicKey: 'k' }, req, { fetchFn: async (u, o) => { sent = JSON.parse(o.body); return reply(200, { stop_reason: 'end_turn', content: [{ type: 'text', text: answer() }] }); } });
  assert.equal(sent.system, req.system);
  assert.deepEqual(sent.messages, [{ role: 'user', content: req.user }], 'exactly what the preview shows');
});

test('Claude: searches, resumes a paused turn, keeps only forwarders with a page it found', async () => {
  const req = buildLiveRequest({ from: 'US', to: 'IL', kg: 1, packages: 1, items: 1, value: null }, { provider: 'anthropic' });
  const bodies = [];
  const paused = [{ type: 'server_tool_use', id: 'a', name: 'web_search', input: {} }, { type: 'web_search_tool_result', tool_use_id: 'a', content: [{ type: 'web_search_result', url: 'https://www.testbox.example/fees' }] }];
  const fetchFn = async (url, o) => {
    assert.equal(url, 'https://api.anthropic.com/v1/messages');
    bodies.push(JSON.parse(o.body));
    if (bodies.length === 1) return reply(200, { stop_reason: 'pause_turn', content: paused });
    return reply(200, { stop_reason: 'end_turn', content: [{ type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } }, { type: 'text', text: `Here you go: ${answer()}` }] });
  };
  const r = await askLivePrices({ provider: 'anthropic', anthropicKey: 'k' }, req, { fetchFn });
  assert.equal(bodies[0].tools[0].name, 'web_search');
  assert.deepEqual(bodies[1].messages[1], { role: 'assistant', content: paused });
  assert.deepEqual(r.forwarders, [{ name: 'TestBox', site: 'testbox.example', fees: '$1 per package', storage: '30 days', combining: 'yes', shipping: '$12', sources: ['testbox.example/fees'] }]);
});

test('Gemini: reads only the listed pages, and only pages it really opened count', async () => {
  const req = buildLiveRequest({ from: 'US', to: 'IL', kg: 1, packages: 1, items: 1, value: null }, { provider: 'gemini', pages: ['testbox.example/fees'] });
  assert.match(req.user, /- https:\/\/testbox\.example\/fees/);
  let body;
  const run = (status) => askLivePrices({ provider: 'gemini', geminiKey: 'k', geminiModel: 'gemini-3.8-flash' }, req, {
    fetchFn: async (u, o) => {
      body = JSON.parse(o.body);
      return reply(200, { candidates: [{ content: { parts: [{ text: answer() }] }, urlContextMetadata: { urlMetadata: [{ retrievedUrl: 'https://testbox.example/fees', urlRetrievalStatus: status }] } }] });
    },
  });
  assert.equal((await run('URL_RETRIEVAL_STATUS_SUCCESS')).forwarders.length, 1);
  assert.deepEqual(body.tools, [{ url_context: {} }]);
  assert.equal((await run('URL_RETRIEVAL_STATUS_ERROR')).forwarders.length, 0);
});

test('live answers: claims to act are dropped, odd shapes are ignored', () => {
  const seen = ['https://testbox.example/fees'];
  assert.equal(validateLive(JSON.parse(answer({ shipping: 'Hopcart will place the order for you' })), seen)[0].shipping, '');
  assert.equal(validateLive(JSON.parse(answer({ site: 'https://phish.example' })), seen)[0].site, '', 'a site it never saw is not shown');
  assert.deepEqual(validateLive(JSON.parse(answer({ sources: [] })), seen), []);
  assert.deepEqual(validateLive({ forwarders: 'x' }, seen), []);
  assert.deepEqual(validateLive(null, seen), []);
});

test('live check needs an online AI with a key', async () => {
  assert.equal(liveStatus({ provider: 'none' }, []), 'off');
  assert.equal(liveStatus({ provider: 'builtin' }, ['x']), 'offline');
  assert.equal(liveStatus({ provider: 'gemini', geminiKey: 'k' }, []), 'no-pages');
  assert.equal(liveStatus({ provider: 'gemini', geminiKey: '' }, ['x']), 'key');
  assert.equal(liveStatus({ provider: 'anthropic', anthropicKey: 'k' }, []), 'ok');
  await assert.rejects(() => askLivePrices({ provider: 'none' }, {}, { fetchFn: () => assert.fail('no request') }), /need a Gemini or Claude key/);
});

test('older saved data without a picker still loads', () => {
  assert.deepEqual(mergeDefaults({ plan: { answers: {} } }).plan.picker, {});
  assert.deepEqual(mergeDefaults({ plan: { picker: [] } }).plan.picker, {});
});
