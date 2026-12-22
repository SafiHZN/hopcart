import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage, byName, source } from '../helpers.mjs';

const kindsOf = (scan) => [...scan.fields].map((f) => `${f.section}:${f.kind}:${f.ref.name}`);
/** A fill instruction exactly as the side panel would send it for this box. */
const fillFor = (scan, name, value) => {
  const f = scan.fields.find((x) => x.ref.name === name);
  return { ref: f.ref, kind: f.kind, section: f.section, label: f.label, value };
};

test('Shopify-style checkout: finds contact/address boxes, never card or discount boxes', () => {
  const { NS } = loadPage('checkout-shopify.html');
  const scan = NS.scan();
  assert.deepEqual(kindsOf(scan), [
    'shipping:email:email',
    'shipping:country:countryCode',
    'shipping:firstName:firstName',
    'shipping:lastName:lastName',
    'shipping:line1:address1',
    'shipping:line2:address2',
    'shipping:city:city',
    'shipping:region:zone',
    'shipping:postal:postalCode',
    'shipping:phone:phone',
  ]);
  const blocked = scan.blocked.map((b) => b.label);
  for (const want of ['Card number', 'Expiration date (MM / YY)', 'Security code', 'Name on card', 'Discount code or gift card']) {
    assert.ok(blocked.includes(want), `blocked list should include ${want}: ${blocked.join(' | ')}`);
  }
  assert.equal(scan.frames, 1, 'counts the payment frame');
  assert.ok(!scan.fields.some((f) => f.section === 'billing'), 'hidden billing section is not offered');
  assert.ok(scan.fields.find((f) => f.kind === 'country').options.some((o) => o.value === 'US'));
  assert.ok(!scan.fields.some((f) => f.hidden || f.reloads || f.switcher));
});

test('fill types approved values, fires input/change only, and never clicks, presses keys or submits', async () => {
  const { NS, doc, events, changes, wasSubmitted, expect } = loadPage('checkout-shopify.html');
  const scan = NS.scan();
  const fills = [
    fillFor(scan, 'address1', '1200 Harbor Blvd'),
    fillFor(scan, 'address2', 'Suite #NL4821'),
    fillFor(scan, 'zone', 'CA'),
    fillFor(scan, 'city', 'Long Beach'),
    fillFor(scan, 'email', 'noa.levi@example.com'),
  ];
  const before = ['marketing', 'save_info', 'ship_std', 'billing_same'].map((id) => doc.getElementById(id).checked);
  const report = await NS.fill(fills, expect);
  assert.equal(report.filled.length, 5, JSON.stringify(report));
  assert.equal(report.stopped, '');
  assert.equal(byName(doc, 'address1').value, '1200 Harbor Blvd');
  assert.equal(byName(doc, 'address2').value, 'Suite #NL4821');
  assert.equal(byName(doc, 'zone').value, 'CA');
  assert.equal(byName(doc, 'city').value, 'Long Beach');
  assert.equal(byName(doc, 'firstName').value, '', 'not approved, so untouched');
  for (const n of ['number', 'expiry', 'verification_value', 'name', 'reductions']) assert.equal(byName(doc, n).value, '', n);
  assert.deepEqual(['marketing', 'save_info', 'ship_std', 'billing_same'].map((id) => doc.getElementById(id).checked), before, 'no box ticked or unticked');
  assert.deepEqual(events, [], 'no clicks, key presses, pointer or focus events');
  assert.equal(wasSubmitted(), false);
  assert.equal(changes.filter((c) => c.startsWith('input:')).length, 5);
  assert.equal(changes.filter((c) => c.startsWith('change:')).length, 5);
  assert.equal(doc.querySelectorAll('[data-hopcart-filled]').length, 5);
  assert.equal(NS.hasBanner(), true);
});

test('a country change stops the fill so the user can check the redrawn boxes', async () => {
  const { NS, doc, expect } = loadPage('checkout-shopify.html');
  const scan = NS.scan();
  const report = await NS.fill([fillFor(scan, 'city', 'Long Beach'), fillFor(scan, 'countryCode', 'US')], expect);
  assert.equal(report.stopped, 'country');
  assert.deepEqual([...report.filled].map((f) => f.kind), ['country'], 'country goes first, then Hopcart stops');
  assert.equal(byName(doc, 'countryCode').value, 'US');
  assert.equal(byName(doc, 'city').value, '');
});

test('if the page tries to send the form after a change, Hopcart blocks it and stops', async () => {
  const { NS, doc, wasSubmitted, expect } = loadPage('checkout-shopify.html');
  // The page's own script: send the form whenever the city changes.
  byName(doc, 'city').addEventListener('change', () => doc.getElementById('checkout').requestSubmit());
  const scan = NS.scan();
  const report = await NS.fill([fillFor(scan, 'city', 'Long Beach'), fillFor(scan, 'postalCode', '90802')], expect);
  assert.equal(report.stopped, 'submit');
  assert.equal(report.stoppedAt, 'City');
  assert.equal(wasSubmitted(), false, "the page's send was blocked");
  assert.equal(byName(doc, 'postalCode').value, '', 'no more boxes after the page reacted');
});

test('fill refuses payment boxes, other sections, changed labels, other pages, unknown kinds and long values', async () => {
  const { NS, doc, expect } = loadPage('checkout-shopify.html');
  const scan = NS.scan();
  const evil = [
    { ref: { name: 'number', nameIndex: 0, tag: 'input' }, kind: 'line1', section: 'shipping', label: 'Card number', value: '4111 1111 1111 1111' },
    { ref: { name: 'reductions', nameIndex: 0, tag: 'input' }, kind: 'line1', section: 'unknown', label: 'Discount code or gift card', value: 'X' },
    { ref: { id: 'marketing', tag: 'input' }, kind: 'email', section: 'shipping', label: 'Email', value: 'a@b.c' },
    { ref: { name: 'billingAddress1', nameIndex: 0, tag: 'input' }, kind: 'line1', section: 'billing', label: 'billingAddress1', value: 'X' },
    { ...fillFor(scan, 'city', 'Long Beach'), section: 'billing' },
    { ...fillFor(scan, 'city', 'Long Beach'), label: 'Something else' },
    { ...fillFor(scan, 'city', 'Long Beach'), kind: 'email' },
  ];
  const r1 = await NS.fill(evil, expect);
  assert.equal(r1.filled.length, 0, JSON.stringify(r1));
  for (const n of ['number', 'reductions', 'billingAddress1', 'city']) assert.equal(byName(doc, n).value, '', n);
  assert.equal(doc.getElementById('marketing').checked, false);
  const r2 = await NS.fill([{ ...fillFor(scan, 'city', 'x'), kind: 'password' }, { ...fillFor(scan, 'city', 'x'.repeat(301)) }], expect);
  assert.equal(r2.filled.length + r2.skipped.length, 0, 'invalid instructions are dropped before anything happens');
  const r3 = await NS.fill([fillFor(scan, 'city', 'Long Beach')], { origin: 'https://other.example', path: expect.path });
  assert.equal(r3.stopped, 'moved');
  assert.equal(byName(doc, 'city').value, '', 'nothing filled on a different page');
});

test('select boxes only accept one of their own options', async () => {
  const { NS, doc, expect } = loadPage('checkout-shopify.html');
  const scan = NS.scan();
  const r = await NS.fill([fillFor(scan, 'zone', 'TX')], expect);
  assert.equal(r.filled.length, 0);
  assert.equal(byName(doc, 'zone').value, '');
});

test('clearMarks removes only what Hopcart added', async () => {
  const { NS, doc, expect } = loadPage('checkout-shopify.html');
  const scan = NS.scan();
  await NS.fill([fillFor(scan, 'city', 'Long Beach')], expect);
  assert.equal(doc.querySelectorAll('[data-hopcart-filled]').length, 1);
  NS.clearMarks();
  assert.equal(doc.querySelectorAll('[data-hopcart-filled]').length, 0);
  assert.equal(NS.hasBanner(), false);
  assert.equal(byName(doc, 'city').style.outline, '');
});

test('hostile page: honeypots, hidden pickers, reloading lists, locked boxes and look-alike ids', async () => {
  const { NS, doc, expect } = loadPage('form-hostile.html', { url: 'https://hostile.example/checkout' });
  const scan = NS.scan();
  const byName2 = Object.fromEntries([...scan.fields].map((f) => [f.ref.name, f]));
  // Honeypots jsdom can detect (the layout-based ones are checked in the real-browser test).
  for (const n of ['hp_phone', 'hp_name', 'hp_address', 'hp_last', 'hp_first']) assert.ok(byName2[n]?.hidden, `${n} should be marked hidden`);
  // The real country list behind a nicer picker stays fillable.
  assert.equal(byName2.country.hidden, undefined);
  assert.equal(byName2.country.switcher, undefined);
  // A list that reloads the page is flagged; a header locale picker is a switcher.
  assert.equal(byName2.state.reloads, true);
  assert.equal(byName2.locale_country.switcher, true);
  // PIN code is a postal code, not a payment PIN.
  assert.equal(byName2.pincode.kind, 'postal');
  // Disabled and inert boxes aren't offered at all.
  assert.ok(!byName2.zip_locked && !byName2.inert_addr2);
  // Clobbering a global name doesn't break Hopcart.
  assert.ok(scan.fields.length > 5);

  // Filling: honeypot and reloading list refused even if asked; number box keeps its value.
  const r = await NS.fill(
    [fillFor(scan, 'hp_phone', '+44 7700 900123'), fillFor(scan, 'state', 'CA'), fillFor(scan, 'phone_number', '+44 7700 900123'), fillFor(scan, 'city', 'Sampletown')],
    expect
  );
  assert.deepEqual([...r.filled].map((f) => f.kind), ['city']);
  assert.equal(byName(doc, 'hp_phone').value, '');
  assert.equal(byName(doc, 'state').value, '');
  assert.equal(byName(doc, 'phone_number').value, '12345', 'a number box keeps its value');
  assert.ok([...r.skipped].some((s) => /only takes numbers/.test(s.reason)));
  NS.clearMarks();
  assert.ok(doc.getElementById('hopcart-banner-host'), "the page's own element is still there");
});

test('WooCommerce: billing section detected; coupon and payment method never offered', () => {
  const { NS } = loadPage('checkout-woo.html', { url: 'https://woo.example/checkout/' });
  const scan = NS.scan();
  assert.deepEqual(kindsOf(scan), [
    'billing:firstName:billing_first_name',
    'billing:lastName:billing_last_name',
    'billing:country:billing_country',
    'billing:line1:billing_address_1',
    'billing:line2:billing_address_2',
    'billing:city:billing_city',
    'billing:postal:billing_postcode',
    'billing:phone:billing_phone',
    'billing:email:billing_email',
  ]);
  const blocked = scan.blocked.map((b) => b.label);
  assert.ok(blocked.includes('Coupon code'));
  assert.ok(blocked.includes('Credit Card (Stripe)'));
});

test('Plain forms without autocomplete: labels are understood, risky boxes are blocked', () => {
  const { NS } = loadPage('form-generic.html', { url: 'https://plain.example/order' });
  const scan = NS.scan();
  assert.deepEqual(kindsOf(scan), [
    'unknown:fullName:fullname',
    'unknown:email:contact',
    'unknown:line1:street',
    'unknown:city:town',
    'unknown:region:prov',
    'unknown:postal:pc',
    'unknown:country:ctry',
    'unknown:phone:tel',
  ]);
  assert.equal(scan.blocked.filter((b) => b.reason === 'password').length, 1);
  for (const want of ['Card number', 'CVV', 'Gift card']) assert.ok(scan.blocked.some((b) => b.label === want), want);
  for (const n of ['un', 'org', 'hidden_addr', 'token', 'city_locked', 'zip_disabled']) assert.ok(!scan.fields.some((f) => f.ref.name === n), n);
});

test('Magento: street[0]/street[1], region select; dialing-code and title selects skipped', () => {
  const { NS } = loadPage('form-magento.html', { url: 'https://mage.example/checkout/' });
  const scan = NS.scan();
  assert.deepEqual(kindsOf(scan), [
    'shipping:email:username',
    'shipping:firstName:firstname',
    'shipping:lastName:lastname',
    'shipping:line1:street[0]',
    'shipping:line2:street[1]',
    'shipping:country:country_id',
    'shipping:region:region_id',
    'shipping:city:city',
    'shipping:postal:postcode',
    'shipping:phone:telephone',
  ]);
});

test('Tricky cases', () => {
  const { NS } = loadPage('form-tricky.html', { url: 'https://tricky.example/' });
  const scan = NS.scan();
  const got = Object.fromEntries([...scan.fields].map((f) => [f.ref.name, f.kind]));
  assert.equal(got.c1, 'country', 'label wrapping a select is read without the option texts');
  assert.equal(got.x2, 'line2', 'aria-labelledby label');
  assert.equal(got.ship_zip, 'postal');
  assert.equal(got.first, 'firstName');
  assert.equal(got.addr_search, 'line1');
  assert.equal(got.street_address, 'line1');
  assert.equal(got.mail_confirm, 'email');
  for (const n of ['holder', 'promo', 'phone_country_code', 'qty', 'search', 'notes', 'otp', 'login', 'ccnumber', 'cardExpiryMonth', 'newsletter']) {
    assert.ok(!(n in got), `${n} must not be fillable`);
  }
  const blockedLabels = scan.blocked.map((b) => b.label).join(' | ');
  for (const want of ['Card holder', 'Promo code', 'otp', 'login', 'ccnumber', 'cardExpiryMonth']) assert.ok(blockedLabels.includes(want), `${want} in ${blockedLabels}`);
});

test('helper is idempotent and scan changes nothing', () => {
  const { NS, w, doc, events, changes } = loadPage('checkout-shopify.html');
  const html = doc.body.innerHTML;
  const scanFn = NS.scan;
  w.eval(source('content/formfill.js')); // injected twice, like pressing the button twice
  assert.equal(w.eval("globalThis[Symbol.for('hopcart.page-helpers')]").scan, scanFn);
  NS.scan();
  NS.scan();
  assert.equal(doc.body.innerHTML, html);
  assert.deepEqual(events, []);
  assert.deepEqual(changes, []);
});

test('autocomplete junk used to switch off autofill does not hide a box from Hopcart', () => {
  const { NS, doc } = loadPage('form-generic.html', { url: 'https://plain.example/order' });
  const city = doc.getElementById('c');
  city.setAttribute('autocomplete', 'nope-4711');
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  assert.ok(scan.fields.some((f) => f.kind === 'city'), 'city still found');
  // A known field Hopcart doesn't fill stays ignored.
  city.setAttribute('autocomplete', 'organization');
  const scan2 = JSON.parse(JSON.stringify(NS.scan()));
  assert.ok(!scan2.fields.some((f) => f.kind === 'city'));
});

test('a box that reformats the value (input mask) keeps it; a box that rejects it is put back', async () => {
  const { NS, doc } = loadPage('form-generic.html', { url: 'https://plain.example/order' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  const phoneField = scan.fields.find((f) => f.kind === 'phone');
  const cityField = scan.fields.find((f) => f.kind === 'city');
  const phone = doc.getElementsByName(phoneField.ref.name)[0];
  const city = doc.getElementsByName(cityField.ref.name)[0];
  phone.addEventListener('input', () => { phone.value = phone.value.replace(/\s+/g, '-'); }); // mask
  city.value = 'Old';
  city.addEventListener('input', () => { if (city.value !== 'Old') city.value = ''; }); // rejects
  const expect = { origin: 'https://plain.example', path: '/order' };
  const r = await NS.fill([
    { ref: phoneField.ref, kind: 'phone', section: phoneField.section, label: phoneField.label, value: '+44 7700 900123' },
    { ref: cityField.ref, kind: 'city', section: cityField.section, label: cityField.label, value: 'Long Beach' },
  ], expect);
  assert.equal(phone.value, '+44-7700-900123');
  assert.deepEqual([...r.filled].map((x) => x.kind), ['phone']);
  assert.equal(r.skipped[0].reason, "the box didn't accept it");
  assert.equal(city.value, 'Old');
});

test('"PIN code" counts as a postcode only when it clearly is one; code-like PIN boxes stay blocked', () => {
  const { NS, doc } = loadPage('form-pins.html', { url: 'https://pins.example/checkout' });
  const c = (id) => NS.classify(doc.getElementById(id));
  for (const id of ['p1', 'p2', 'p3', 'p4']) assert.equal(c(id).blocked, true, `${id} blocked`);
  assert.equal(c('p5').kind, 'postal', 'with other address boxes');
  assert.equal(c('q1').blocked, true, 'unclear, with no address boxes around it');
  assert.equal(c('q2').kind, 'postal', 'labelled just "Pincode"');
});

test('boxes inside a card or gift-card section are payment boxes; a card billing address is not', () => {
  const { NS, doc } = loadPage('form-sections.html', { url: 'https://sections.example/checkout' });
  const c = (id) => NS.classify(doc.getElementById(id));
  assert.equal(c('nm').blocked, true, '"Name" under "Card details" is the name on the card');
  assert.equal(c('em').blocked, true);
  assert.equal(c('gp').blocked, true, '"PIN code" in a gift-card section is never a postcode');
  assert.equal(c('bc').kind, 'city', 'a card billing address is still an address');
  assert.equal(c('ct').kind, 'city');
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  assert.ok(!scan.fields.some((f) => f.ref.name === 'gpin'), "the gift-card PIN's value isn't read");
});

test('a ticking countdown in a heading does not make Hopcart refuse to fill', () => {
  const { NS, doc } = loadPage('form-sections.html', { url: 'https://sections.example/checkout' });
  const scan = JSON.parse(JSON.stringify(NS.scan()));
  const city = scan.fields.find((f) => f.ref.name === 'city');
  assert.equal(city.heading, 'Shipping (reserved for #:#)');
  doc.querySelector('legend').textContent = 'Shipping (reserved for 9:41)';
  return NS.fill([{ ref: city.ref, kind: city.kind, section: city.section, label: city.label, heading: city.heading, value: 'Long Beach' }], { origin: 'https://sections.example', path: '/checkout' }).then((r) => {
    assert.equal(r.filled.length, 1);
    assert.equal(doc.getElementById('ct').value, 'Long Beach');
  });
});

test('the card rule reads the heading just before the box, in its own form', () => {
  const { NS, doc } = loadPage('form-headings.html', { url: 'https://headings.example/pay' });
  const c = (id) => NS.classify(doc.getElementById(id));
  assert.equal(c('cn').blocked, true, 'name under "Pay with card"');
  assert.equal(c('bc').kind, 'city', '"Billing address" comes after "Pay with card"');
  assert.equal(c('uc').kind, 'city', 'a page title outside the form does not count');
  assert.equal(c('sn').blocked, true, 'its own section is "Card details"');
  assert.equal(c('sc').kind, 'city', 'a heading in another section, or after the box, does not count');
});
