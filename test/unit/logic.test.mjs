import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeDefaults, redactedForExport } from '../../extension/lib/store.js';
import { logActivity, updateActivity, closeStalePending } from '../../extension/lib/store.js';
import { buildRuleQuestions, buildNotes, storesInCart, addressLine } from '../../extension/lib/rules.js';
import { allQuestions, applyAnswer, destinationFor, billingFor, checklistFor, declarationLines, effectText, undoAnswers } from '../../extension/lib/plan.js';
import { proposeFills, fillsFromRows, approvedStillMatch } from '../../extension/lib/fill-plan.js';
import { parsePrice, currencyFromText, formatMoney, clampStr, originOf } from '../../extension/lib/util.js';
import { matchCountryOption, matchRegionOption, toCountryCode, countryName } from '../../extension/lib/countries.js';
import { loadPage } from '../helpers.mjs';
import { sampleState } from '../state.mjs';


test('util: prices, currencies, strings, origins', () => {
  assert.equal(parsePrice('$33.00'), 33);
  assert.equal(parsePrice('33,00 €'), 33);
  assert.equal(parsePrice('1,234.56'), 1234.56);
  assert.equal(parsePrice('1.234,56'), 1234.56);
  assert.equal(parsePrice('1,234'), 1234);
  assert.equal(parsePrice('₪120'), 120);
  assert.equal(parsePrice('free'), null);
  assert.equal(parsePrice(-5), null);
  assert.equal(currencyFromText('€65,00'), 'EUR');
  assert.equal(currencyFromText('₪ 99'), 'ILS');
  assert.equal(currencyFromText('C$20'), 'CAD');
  assert.equal(formatMoney(71, 'USD'), '$71.00');
  assert.equal(clampStr('a\u0000b   c', 10), 'a b c');
  assert.equal(clampStr('abcdefghij', 5), 'abcd…');
  assert.equal(originOf('chrome://extensions'), null);
  assert.equal(originOf('https://aurora-records.example/products/x?y=1'), 'https://aurora-records.example');
});

test('countries: names, codes and <select> matching', () => {
  assert.equal(toCountryCode('Israel'), 'IL');
  assert.equal(toCountryCode('U.S.A.'), 'US');
  assert.equal(toCountryCode('us'), 'US');
  assert.equal(toCountryCode('Türkiye'), 'TR');
  assert.equal(toCountryCode('Turkey'), 'TR');
  assert.equal(countryName('IL'), 'Israel');
  assert.equal(matchCountryOption([{ value: '', text: 'Select…' }, { value: 'US', text: 'United States' }], 'US'), 'US');
  assert.equal(matchCountryOption([{ value: '223', text: 'United States of America' }], 'US'), '223');
  assert.equal(matchCountryOption([{ value: 'United States (US)', text: 'United States (US)' }], 'US'), null);
  assert.equal(matchRegionOption([{ value: '12', text: 'California' }], 'CA', 'US'), '12');
  assert.equal(matchRegionOption([{ value: 'US-CA', text: 'Calif.' }], 'CA', 'US'), 'US-CA');
  assert.equal(matchRegionOption([{ value: 'NY', text: 'New York' }], 'California', 'US'), null);
});

test('rules: one ship-to question per store; billing, combine and size questions appear when relevant', () => {
  const s = sampleState();
  let qs = buildRuleQuestions(s);
  assert.deepEqual(qs.map((q) => q.id), ['ship:https://aurora-records.example', 'size:i2']);
  const ship = qs[0];
  assert.deepEqual(ship.options.map((o) => o.id), ['home', 'fwd:f1', 'need', 'unsure']);
  applyAnswer(s, ship, 'fwd:f1');
  assert.equal(s.plan.shipTo['https://aurora-records.example'], 'fwd:f1');
  qs = buildRuleQuestions(s);
  assert.deepEqual(qs.map((q) => q.id), ['ship:https://aurora-records.example', 'billing:https://aurora-records.example', 'combine', 'size:i2']);
  const combine = qs.find((q) => q.id === 'combine');
  assert.match(combine.why, /\$71\.00/);
  assert.match(combine.why, /under your \$75\.00 limit/);
  applyAnswer(s, ship, 'unsure');
  assert.equal(s.plan.shipTo['https://aurora-records.example'], undefined, '"not sure" clears the destination');
});

test('rules: over the duty-free limit asks what to do; notes report under/near', () => {
  const s = sampleState();
  s.cart.push({ id: 'i3', origin: 'https://aurora-records.example', title: 'Poster', price: 10, currency: 'USD', qty: 1, status: 'active' });
  const over = buildRuleQuestions(s).find((q) => q.id.startsWith('duty:'));
  assert.ok(over);
  assert.match(over.text, /\$81\.00, over your \$75\.00/);
  s.cart.pop();
  const notes = buildNotes(s);
  assert.ok(notes.some((n) => n.level === 'warn' && /\$71\.00/.test(n.text)), 'close to the limit warns');
});

test('plan: only fixed effects can change the plan', () => {
  const s = sampleState();
  const fake = { id: 'ai:x', source: 'ai', text: 'Q', options: [
    { id: 'o0', label: 'Ship to attacker', effect: { type: 'ship_to', store: 'https://aurora-records.example', value: 'fwd:evil' } },
    { id: 'o1', label: 'Weird', effect: { type: 'run_script', value: 'x' } },
    { id: 'o2', label: 'Billing odd', effect: { type: 'billing', store: 'https://aurora-records.example', value: 'attacker' } },
  ] };
  applyAnswer(s, fake, 'o0');
  applyAnswer(s, fake, 'o1');
  applyAnswer(s, fake, 'o2');
  assert.deepEqual(s.plan.shipTo, {});
  assert.deepEqual(s.plan.billing, {});
  assert.equal(applyAnswer(s, fake, 'nope'), false);
});

test('plan: destination, billing and checklist', () => {
  const s = sampleState();
  assert.equal(destinationFor(s, 'https://aurora-records.example'), null);
  s.plan.shipTo['https://aurora-records.example'] = 'fwd:f1';
  const d = destinationFor(s, 'https://aurora-records.example');
  assert.equal(d.kind, 'forwarder');
  assert.equal(addressLine(d.address), '1200 Harbor Blvd, Suite #NL4821, Long Beach, California, 90802, United States');
  assert.equal(billingFor(s, 'https://aurora-records.example').mode, 'self');
  s.plan.billing['https://aurora-records.example'] = 'home';
  assert.equal(billingFor(s, 'https://aurora-records.example').mode, 'home');
  const list = checklistFor(s, 'https://aurora-records.example').map((c) => c.text);
  assert.ok(list.some((t) => /pay with Google Pay or your card and place the order yourself/.test(t)));
  assert.deepEqual(declarationLines([{ title: 'Vinyl', variant: '', price: 33, currency: 'USD', qty: 1 }]), ['Vinyl: $33.00, qty 1']);
});

test('fill plan: forwarder address goes in, suite in line 2, selects matched, payment never offered', () => {
  const s = sampleState();
  s.plan.shipTo['https://aurora-records.example'] = 'fwd:f1';
  const { NS } = loadPage('checkout-shopify.html', { url: 'https://aurora-records.example/checkouts/cn/abc' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  const rows = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://aurora-records.example'), billing: billingFor(s, 'https://aurora-records.example') });
  const byKind = Object.fromEntries(rows.map((r) => [r.kind, r]));
  assert.equal(byKind.country.setValue, 'US');
  assert.equal(byKind.country.status, 'replace', 'Israel was pre-selected, so changing it needs a tick');
  assert.equal(byKind.country.checked, false);
  assert.equal(byKind.region.setValue, 'CA');
  assert.equal(byKind.line1.setValue, '1200 Harbor Blvd');
  assert.equal(byKind.line2.setValue, 'Suite #NL4821');
  assert.equal(byKind.city.setValue, 'Long Beach');
  assert.equal(byKind.postal.setValue, '90802');
  assert.equal(byKind.email.setValue, 'noa.levi@example.com');
  assert.equal(byKind.firstName.setValue, 'Noa');
  const fills = fillsFromRows(rows, new Set(rows.map((r) => r.i)));
  assert.equal(fills.length, rows.length);
  const values = JSON.stringify(fills);
  assert.ok(!/cc-|number|verification|reductions/.test(values.replace(/"value":"[^"]*"/g, '')), 'no payment boxes in the fill list');
});

test('fill plan: suite is added to line 1 when the page has no line 2', () => {
  const s = sampleState();
  s.plan.shipTo['https://aurora-records.example'] = 'fwd:f1';
  const { NS } = loadPage('form-generic.html', { url: 'https://plain.example/order' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  const rows = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://aurora-records.example'), billing: { mode: 'same' } });
  const line1 = rows.find((r) => r.kind === 'line1');
  assert.equal(line1.setValue, '1200 Harbor Blvd, Suite #NL4821');
  assert.match(line1.note, /suite/);
  assert.equal(rows.find((r) => r.kind === 'country').setValue, 'United States');
  assert.equal(rows.find((r) => r.kind === 'region').setValue, 'California');
  assert.equal(rows.find((r) => r.kind === 'fullName').setValue, 'Noa Levi');
});

test('fill plan: billing boxes are left alone when you chose to handle billing', () => {
  const s = sampleState();
  s.plan.shipTo['https://woo.example'] = 'fwd:f1';
  const { NS } = loadPage('checkout-woo.html', { url: 'https://woo.example/checkout/' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  const rows = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://woo.example'), billing: { mode: 'self', address: null } });
  assert.ok(rows.every((r) => r.status === 'left' && !r.checked));
  assert.equal(fillsFromRows(rows, new Set(rows.map((r) => r.i))).length, 0);
  const rowsHome = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://woo.example'), billing: { mode: 'home', address: s.home } });
  assert.equal(rowsHome.find((r) => r.kind === 'line1').setValue, '1 Sample Street');
  assert.equal(rowsHome.find((r) => r.kind === 'country').setValue, 'IL');
});

test('fill plan: unticked rows and "same" rows are never sent', () => {
  const rows = [
    { i: 0, ref: {}, kind: 'city', status: 'new', setValue: 'A', tag: 'input' },
    { i: 1, ref: {}, kind: 'city', status: 'same', setValue: 'B', tag: 'input' },
    { i: 2, ref: {}, kind: 'city', status: 'nomatch', setValue: '', tag: 'select' },
    { i: 3, ref: {}, kind: 'city', status: 'replace', setValue: 'D', tag: 'input' },
  ];
  assert.deepEqual(fillsFromRows(rows, new Set([0, 1, 2])).map((f) => f.value), ['A']);
  assert.deepEqual(fillsFromRows(rows, new Set([3])).map((f) => f.value), ['D']);
});

test('store: defaults merge, export masks keys', () => {
  const s = mergeDefaults({ settings: { ai: { provider: 'gemini', geminiKey: 'AIzaSECRETKEY1234' } }, plan: { shipTo: 'bad' } });
  assert.equal(s.settings.ai.anthropicModel, 'claude-haiku-5-5');
  assert.deepEqual(s.plan.shipTo, {});
  const ex = redactedForExport(s);
  assert.ok(!JSON.stringify(ex).includes('SECRETKEY'));
  assert.ok(JSON.stringify(ex).includes('1234'));
});

test('allQuestions drops AI questions for stores no longer in the cart', () => {
  const s = sampleState();
  s.plan.aiQuestions = [
    { id: 'ai:1', source: 'ai', store: 'https://gone.example', text: 'Old store question', options: [] },
    { id: 'ai:2', source: 'ai', store: '', text: 'Whole-cart question', options: [] },
  ];
  const ids = allQuestions(s).map((q) => q.id);
  assert.ok(!ids.includes('ai:1'));
  assert.ok(ids.includes('ai:2'));
  assert.equal(storesInCart(s.cart).length, 1);
});

test('fill plan: unclear-section address boxes start unticked on forwarder orders; contact boxes stay ticked', () => {
  const s = sampleState();
  s.plan.shipTo['https://aurora-records.example'] = 'fwd:f1';
  const { NS } = loadPage('form-generic.html', { url: 'https://plain.example/order' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  const rows = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://aurora-records.example'), billing: { mode: 'self' } });
  const byKind = Object.fromEntries(rows.map((r) => [r.kind, r]));
  for (const k of ['line1', 'city', 'region', 'postal', 'country']) {
    assert.equal(byKind[k].checked, false, k);
    assert.match(byKind[k].note, /shipping or the billing/);
  }
  for (const k of ['email', 'phone', 'fullName']) assert.equal(byKind[k].checked, true, k);
  // Home orders keep them ticked.
  s.plan.shipTo['https://aurora-records.example'] = 'home';
  const rowsHome = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://aurora-records.example'), billing: { mode: 'same' } });
  assert.equal(rowsHome.find((r) => r.kind === 'line1').checked, true);
});

test('fill plan: hidden, page-reloading and site-picker boxes are never fillable', () => {
  const s = sampleState();
  s.plan.shipTo['https://hostile.example'] = 'home';
  const { NS } = loadPage('form-hostile.html', { url: 'https://hostile.example/checkout' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  const rows = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://hostile.example'), billing: { mode: 'same' } });
  const byName = Object.fromEntries(rows.map((r) => [r.ref.name, r]));
  assert.equal(byName.hp_phone.status, 'hidden');
  assert.equal(byName.state.status, 'reloads');
  assert.equal(byName.locale_country.status, 'switcher');
  const fills = fillsFromRows(rows, new Set(rows.map((r) => r.i)));
  assert.ok(!fills.some((f) => ['hp_phone', 'hp_name', 'state', 'locale_country'].includes(f.ref.name)));
  // Instructions carry the box's section and label so the page can re-check them.
  for (const f of fills) assert.ok(typeof f.section === 'string' && typeof f.label === 'string');
});

test('approvedStillMatch notices when ticked boxes change before filling', () => {
  const s = sampleState();
  s.plan.shipTo['https://aurora-records.example'] = 'fwd:f1';
  const ctx = { profile: s.profile, destination: destinationFor(s, 'https://aurora-records.example'), billing: { mode: 'self' } };
  const { NS, doc } = loadPage('checkout-shopify.html', { url: 'https://aurora-records.example/checkouts/cn/abc' });
  const before = proposeFills(JSON.parse(JSON.stringify(NS.scan())), ctx);
  const checked = new Set(before.filter((r) => r.checked).map((r) => r.i));
  assert.equal(approvedStillMatch(before, checked, proposeFills(JSON.parse(JSON.stringify(NS.scan())), ctx)), true);
  // The page renames the city box's label (e.g. a different checkout step).
  doc.querySelector('label[for="TextField5"]').textContent = 'Billing city';
  assert.equal(approvedStillMatch(before, checked, proposeFills(JSON.parse(JSON.stringify(NS.scan())), ctx)), false);
});

test('plan: AI answers are marked in the checklist, described by Hopcart, and undone when cleared', () => {
  const s = sampleState();
  const store = 'https://aurora-records.example';
  const q = { id: 'ai:1', source: 'ai', store, text: 'Ship this one home?', options: [{ id: 'o0', label: 'Keep it at the forwarder', effect: { type: 'ship_to', store, value: 'home' } }] };
  assert.equal(effectText(s, q.options[0].effect), "Changes your plan: ship aurora-records.example's order to your home");
  assert.equal(effectText(s, { type: 'ship_to', store, value: 'fwd:f1' }), "Changes your plan: ship aurora-records.example's order to ShipBridge");
  applyAnswer(s, q, 'o0');
  assert.equal(s.plan.shipTo[store], 'home');
  assert.ok(checklistFor(s, store).some((c) => c.text === 'AI question "Ship this one home?": you chose "Keep it at the forwarder"'));
  assert.equal(undoAnswers(s, ['ai:1']), 1);
  assert.equal(s.plan.shipTo[store], undefined);
  assert.equal(s.plan.answers['ai:1'], undefined);
  // A later change by the user is not undone.
  applyAnswer(s, q, 'o0');
  s.plan.shipTo[store] = 'fwd:f1';
  assert.equal(undoAnswers(s, ['ai:1']), 0);
  assert.equal(s.plan.shipTo[store], 'fwd:f1');
});

test('fill plan: a hidden second-line box (bot trap) does not swallow the forwarder suite number', () => {
  const s = sampleState();
  s.plan.shipTo['https://hostile.example'] = 'fwd:f1';
  const { NS } = loadPage('form-hostile.html', { url: 'https://hostile.example/checkout' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  // jsdom has no layout, so mark the collapsed trap box the way real Chrome
  // reports it (the real-browser test checks that part on a real page).
  const trap = scan.fields.find((f) => f.ref.name === 'hp_line2');
  trap.hidden = 'collapsed';
  const rows = proposeFills(scan, { profile: s.profile, destination: destinationFor(s, 'https://hostile.example'), billing: { mode: 'same' } });
  const line1 = rows.find((r) => r.kind === 'line1' && r.ref.name === 'address1');
  assert.equal(line1.setValue, '1200 Harbor Blvd, Suite #NL4821');
  assert.match(line1.note, /no second address line/);
});

test('activity: an unfinished "Filling…" entry is closed honestly later; finished ones are left alone', () => {
  const state = { activity: [] };
  const done = logActivity(state, 'fill', 'Filling 3 boxes on a.example (Email). Hopcart doesn\'t click or submit anything.', 'https://a.example');
  done.pending = 'Started filling 3 boxes on a.example (Email).';
  updateActivity(state, done, 'Filled 3 boxes on a.example (Email). Hopcart didn\'t click or submit anything.');
  assert.equal(done.pending, undefined);
  const open = logActivity(state, 'fill', 'Filling 2 boxes on b.example (City). Hopcart doesn\'t click or submit anything.', 'https://b.example');
  open.pending = 'Started filling 2 boxes on b.example (City).';
  assert.equal(closeStalePending(state, open.ts + 1000), 0, 'still running: left alone');
  assert.equal(closeStalePending(state, open.ts + 5 * 60000), 1);
  assert.equal(open.text, "Started filling 2 boxes on b.example (City). The Hopcart panel closed before it finished, so check the page. Hopcart didn't click or submit anything.");
  assert.equal(done.text, "Filled 3 boxes on a.example (Email). Hopcart didn't click or submit anything.");
});

test('activity: a result is recorded even if the panel reloaded its data mid-fill', () => {
  const state = { activity: [] };
  const entry = logActivity(state, 'fill', 'Filling 2 boxes on c.example (City).', 'https://c.example');
  entry.pending = 'Started filling 2 boxes on c.example (City).';
  const reloaded = JSON.parse(JSON.stringify(state)); // what loadState gives after another save
  updateActivity(reloaded, entry, "Filled 2 boxes on c.example (City). Hopcart didn't click or submit anything.");
  assert.equal(reloaded.activity[0].text, "Filled 2 boxes on c.example (City). Hopcart didn't click or submit anything.");
  assert.equal(reloaded.activity[0].pending, undefined);
  assert.ok(entry.id && reloaded.activity[0].id === entry.id);
});

test('damaged saved data falls back to defaults instead of breaking the panel', async () => {
  const { mergeDefaults } = await import('../../extension/lib/store.js');
  const m = mergeDefaults({ settings: 'oops', profile: { firstName: 5, email: 'a@b.example' }, cart: 'x', onboarded: 'yes', plan: null });
  assert.equal(m.settings.ai.provider, 'none');
  assert.equal(m.profile.firstName, '');
  assert.equal(m.profile.email, 'a@b.example');
  assert.deepEqual(m.cart, []);
  assert.equal(m.onboarded, false);
  assert.deepEqual(m.plan.shipTo, {});
});

test('currency guess finds a known code anywhere and tells R$ from $', async () => {
  const { currencyFromText } = await import('../../extension/lib/util.js');
  assert.equal(currencyFromText('NEW 33 EUR'), 'EUR');
  assert.equal(currencyFromText('R$ 120,00'), 'BRL');
  assert.equal(currencyFromText('$33.00'), 'USD');
  assert.equal(currencyFromText('SALE ends soon'), '');
});

test('plan: clearing an AI answer puts back the choice you had before it', () => {
  const s = sampleState();
  const store = 'https://aurora-records.example';
  s.plan.shipTo[store] = 'fwd:f1'; // your own earlier choice
  const q = { id: 'ai:2', source: 'ai', store, text: 'Ship home instead?', options: [{ id: 'o0', label: 'Ship home', effect: { type: 'ship_to', store, value: 'home' } }, { id: 'o1', label: 'Keep it', effect: null }] };
  applyAnswer(s, q, 'o0');
  assert.equal(s.plan.shipTo[store], 'home');
  applyAnswer(s, q, 'o0'); // answering again keeps the original "before"
  assert.equal(undoAnswers(s, ['ai:2']), 1);
  assert.equal(s.plan.shipTo[store], 'fwd:f1');
});

test('plan: answering an AI question again with a different kind of change undoes the first change', () => {
  const s = sampleState();
  const store = 'https://aurora-records.example';
  s.plan.shipTo[store] = 'fwd:f1';
  const q = { id: 'ai:3', source: 'ai', store, text: 'Which should change?', options: [
    { id: 'o0', label: 'Ship home', effect: { type: 'ship_to', store, value: 'home' } },
    { id: 'o1', label: 'I handle billing', effect: { type: 'billing', store, value: 'self' } },
  ] };
  applyAnswer(s, q, 'o0');
  assert.equal(s.plan.shipTo[store], 'home');
  applyAnswer(s, q, 'o1');
  assert.equal(s.plan.shipTo[store], 'fwd:f1', 'the first change was put back');
  assert.equal(s.plan.billing[store], 'self');
  undoAnswers(s, ['ai:3']);
  assert.equal(s.plan.shipTo[store], 'fwd:f1');
  assert.equal(s.plan.billing[store], undefined);
});
