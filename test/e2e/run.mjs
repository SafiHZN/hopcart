// End-to-end test in real Chrome: loads the test build, sets Hopcart up through
// its own screens, adds items from test product pages, plans, and fills a
// test checkout. Proves on a real page that nothing was clicked or submitted.
// Also saves screenshots for the store listing.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
// Accessibility rules (WCAG 2.1 A/AA and best practice) checked on each panel screen.
const AXE_SRC = fs.readFileSync(path.join(ROOT, 'node_modules/axe-core/axe.min.js'), 'utf8');
const a11yProblems = [];
let a11yScreens = 0;
const FIX = path.join(ROOT, 'test/fixtures');
const EXT = path.join(ROOT, 'dist/hopcart-test');
const SHOTS = path.join(ROOT, 'store/shots');
fs.mkdirSync(SHOTS, { recursive: true });

// --- tiny test web server ---
const PAGES = path.join(ROOT, 'test/e2e/pages');
const serverLog = []; // every request the test pages made: "METHOD /path"
// Records any click, key or pointer event on the page (Hopcart must cause none).
const SPY = `<script>(function(){window.__events=[];['click','dblclick','auxclick','mousedown','mouseup','pointerdown','pointerup','keydown','keyup','keypress'].forEach(function(t){window.addEventListener(t,function(e){window.__events.push(t+':'+((e.target&&(e.target.id||e.target.name||e.target.tagName))||''));},true);});})();</script>`;
const shopifyJson = { title: 'Static Logo Tee', variants: [{ id: 4001, title: 'XS', price: 3800, available: true }, { id: 4002, title: 'S', price: 3800, available: true }] };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  serverLog.push(`${req.method} ${url.pathname}`);
  if (url.pathname === '/products/static-logo-tee.js') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(shopifyJson));
    return;
  }
  if (['/left', '/sent', '/order', '/set-locale'].includes(url.pathname)) {
    // Where a page lands after sending a form. Slow on purpose, like a real store.
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Next page</title><p>The form was sent.</p>');
    }, 300);
    return;
  }
  let p;
  if (url.pathname.startsWith('/e2e/')) p = path.join(PAGES, path.basename(url.pathname));
  else {
    const map = { '/products/midnight-static-vinyl': 'product-jsonld.html', '/products/static-logo-tee': 'product-shopify.html', '/checkouts/cn/abc': 'checkout-shopify.html' };
    p = path.join(FIX, path.basename(map[url.pathname] || url.pathname.slice(1)));
  }
  if (!fs.existsSync(p)) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  let html = fs.readFileSync(p, 'utf8');
  if (!html.includes('window.__events')) html = html.replace('</body>', `${SPY}</body>`);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hopcart-e2e-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: process.env.CHROME_PATH || undefined,
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-default-browser-check'],
  viewport: { width: 1280, height: 800 },
});

// Every web request made by any page in the browser, the side panel included.
const netLog = [];
context.on('request', (r) => netLog.push(r.url()));

const results = [];
function ok(name) {
  results.push(name);
  console.log(`  ✓ ${name}`);
}

try {
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  ok(`extension loaded (${extId})`);

  const store = await context.newPage();
  await store.goto(`${BASE}/products/midnight-static-vinyl`);
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 400, height: 800 });
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  const storeTabId = await panel.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0]?.id, `${BASE}/products/midnight-static-vinyl`);
  assert.ok(storeTabId, 'found the store tab');
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?target=${storeTabId}`);

  // Asks Hopcart's own page helper (in its private script world) whether its
  // note is on the page. The page itself can't see or fake it.
  const hasBanner = () =>
    panel.evaluate(async (tabId) => {
      const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => !!globalThis[Symbol.for('hopcart.page-helpers')]?.hasBanner?.() });
      return r?.result;
    }, storeTabId);
  const tickAll = async () => {
    for (const box of await panel.getByRole('checkbox', { name: /^Fill / }).all()) await box.check();
  };
  const fillButton = () => panel.getByRole('button', { name: /^Fill \d+ ticked box/ });
  const a11y = async (name) => {
    await panel.evaluate(AXE_SRC);
    const v = await panel.evaluate(() =>
      window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }).then((r) => r.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`))
    );
    a11yScreens += 1;
    if (v.length) a11yProblems.push(`${name}: ${v.join('; ')}`);
  };

  // Onboarding explains everything before anything else is possible.
  await panel.getByRole('heading', { name: 'Before you start' }).waitFor();
  for (const t of ['Click buttons, tick boxes, press keys or submit forms', 'Place orders or pay, with Google Pay, cards or anything else', 'Send your name, email, phone or addresses to an AI']) {
    await panel.getByText(t).first().waitFor();
  }
  await panel.screenshot({ path: path.join(SHOTS, 'panel-onboarding.png'), fullPage: false });
  await panel.getByRole('heading', { name: 'What Hopcart saves' }).waitFor();
  await panel.getByText('https://safihzn.github.io/hopcart/privacy.html').waitFor();
  await a11y('onboarding');
  await panel.getByText(/"Ask AI" or "Check live prices with AI"/).waitFor();
  const nothingSaved = async () => assert.deepEqual(await panel.evaluate(() => chrome.storage.local.get(null)), {}, 'nothing is saved before you agree');
  await nothingSaved();
  // Not agreeing: leaving, coming back and the right-click menu don't get past it.
  await panel.reload();
  await panel.getByRole('heading', { name: 'Before you start' }).waitFor();
  await panel.evaluate(async (tabId) => {
    const { windowId } = await chrome.tabs.get(tabId);
    await chrome.storage.session.set({ invoked: { tabId, windowId, intent: 'add', at: Date.now() } });
  }, storeTabId);
  await panel.waitForFunction(async () => (await chrome.storage.session.get('invoked')).invoked?.handled);
  assert.equal(await panel.getByRole('tab').count(), 0, 'no tabs before you agree');
  assert.equal(await panel.getByRole('heading', { name: 'Check this item' }).count(), 0);
  await nothingSaved();
  await panel.getByRole('button', { name: 'I agree. Set up my details' }).click();
  ok('onboarding shows the never-do list and what is saved, and saves nothing until you agree');

  // Settings, through the real form.
  await panel.getByLabel('First name').fill('Noa');
  await panel.getByLabel('Last name').fill('Levi');
  await panel.getByLabel('Email').fill('noa.levi@example.com');
  await panel.getByLabel('Phone').fill('+44 7700 900123');
  await panel.getByLabel('Address line 1').first().fill('1 Sample Street');
  await panel.getByLabel('City').first().fill('Sampletown');
  await panel.getByLabel('State / district').first().fill('Sample District');
  await panel.getByLabel('ZIP / postal code').first().fill('0000000');
  await panel.getByLabel('Country').first().selectOption('IL');
  await panel.getByRole('button', { name: 'Save details' }).click();
  await panel.getByLabel('Duty-free limit').fill('75');
  await panel.locator('.card', { hasText: 'Customs and timing' }).getByRole('button', { name: 'Save' }).click();
  const saved = await panel.evaluate(() => chrome.storage.local.get(['profile', 'home', 'settings']));
  assert.equal(saved.profile.email, 'noa.levi@example.com');
  assert.equal(saved.home.country, 'IL');
  assert.equal(saved.settings.dutyFreeLimit, 75);
  assert.equal(saved.settings.country, 'IL');
  ok('settings saved through the UI');

  // Add the vinyl.
  await panel.getByRole('tab', { name: /Cart/ }).click();
  await panel.getByText('127.0.0.1').first().waitFor();
  await panel.getByRole('button', { name: '+ Add item from this page' }).click();
  await panel.getByRole('heading', { name: 'Check this item' }).waitFor();
  assert.equal(await panel.getByLabel('Item').inputValue(), 'Midnight Static Signed Vinyl (Cover 2)');
  assert.equal(await panel.getByLabel('Price (each)').inputValue(), '33');
  assert.equal(await panel.getByLabel('Size / colour / options').inputValue(), 'Format: LP');
  await panel.screenshot({ path: path.join(SHOTS, 'panel-review-item.png') });
  await panel.getByRole('button', { name: 'Save to my list' }).click();
  assert.deepEqual(await store.evaluate(() => window.__events), [], 'no clicks/keys on the product page');
  ok('vinyl read from JSON-LD and saved after review');

  // Add the tee (Shopify product data).
  await store.goto(`${BASE}/products/static-logo-tee`);
  await panel.waitForTimeout(400);
  await panel.getByRole('button', { name: '+ Add item from this page' }).click();
  await panel.getByRole('heading', { name: 'Check this item' }).waitFor();
  assert.equal(await panel.getByLabel('Size / colour / options').inputValue(), 'S');
  assert.equal(await panel.getByLabel('Price (each)').inputValue(), '38');
  await panel.getByRole('button', { name: 'Save to my list' }).click();
  await panel.getByText('$71.00').first().waitFor();
  await panel.screenshot({ path: path.join(SHOTS, 'panel-cart.png') });
  ok('tee read from Shopify product data; cart total $71.00');

  // Plan.
  await panel.getByRole('tab', { name: /Plan/ }).click();
  // No forwarder yet: compare, pick and add its address without leaving the question.
  await panel.getByRole('button', { name: 'No, I need a forwarder' }).click();
  await panel.getByRole('heading', { name: 'Pick a package forwarder' }).waitFor();
  assert.equal(await panel.getByLabel('Store ships from').inputValue(), 'US', 'guessed from the dollar prices');
  assert.equal(await panel.locator('.fwd').count(), 3);
  assert.match(await panel.locator('.fwd').first().innerText(), /best fit for this cart[\s\S]*FakeFly[\s\S]*No fees for one package/i);
  await panel.getByText('Needs your own Gemini or Claude key.').waitFor();
  await panel.screenshot({ path: path.join(SHOTS, 'panel-forwarders.png'), fullPage: true });
  await a11y('forwarder comparison');
  await panel.getByLabel('Store ships from').selectOption('GB');
  await panel.getByText('Hopcart has no built-in comparison for United Kingdom to Israel yet.').waitFor();
  await panel.getByRole('button', { name: 'I already have one, or want another' }).waitFor();
  await panel.getByLabel('Store ships from').selectOption('US');
  await panel.getByRole('button', { name: 'Choose TestBox' }).click();
  await panel.getByText('testbox.example', { exact: true }).waitFor();
  assert.equal(await panel.getByLabel("Forwarder's name").inputValue(), 'TestBox');
  assert.equal(await panel.getByLabel('Country').inputValue(), 'US');
  assert.equal(await panel.locator('#app a[href]').count(), 0, 'no links out of the panel');
  await panel.getByLabel('Address line 1').fill('1200 Harbor Blvd');
  // What you typed is still there after looking at another tab.
  await panel.getByRole('tab', { name: /Cart/ }).click();
  await panel.getByRole('tab', { name: /Plan/ }).click();
  assert.equal(await panel.getByLabel('Address line 1').inputValue(), '1200 Harbor Blvd');
  await panel.getByRole('button', { name: 'Save and use for this store' }).click(); // city missing: nothing saved
  assert.deepEqual((await panel.evaluate(() => chrome.storage.local.get('forwarders'))).forwarders || [], []);
  await panel.getByLabel("Forwarder's name").fill('ShipBridge');
  await panel.getByLabel('Address line 2').fill('Suite #NL4821');
  await panel.getByLabel('City').fill('Long Beach');
  await panel.getByLabel('State / district').fill('CA');
  await panel.getByLabel('ZIP / postal code').fill('90802');
  await panel.screenshot({ path: path.join(SHOTS, 'panel-forwarder-address.png'), fullPage: true });
  await a11y('forwarder address in the plan');
  await panel.getByRole('button', { name: 'Save and use for this store' }).click();
  await panel.getByText(/: ships to ShipBridge \(Long Beach, California\)$/).waitFor();
  assert.equal(await panel.getByRole('button', { name: /No, use ShipBridge/ }).getAttribute('aria-pressed'), 'true');
  assert.equal(await panel.getByRole('heading', { name: 'Pick a package forwarder' }).count(), 0);
  ok('no forwarder: compared, picked and added in the plan question itself');

  // Live check with a key: you see exactly what would be sent. Cancelled here, so nothing is.
  await panel.evaluate(async () => {
    const { settings, plan } = await chrome.storage.local.get(['settings', 'plan']);
    settings.ai = { ...settings.ai, provider: 'anthropic', anthropicKey: 'sk-test' };
    const origin = Object.keys(plan.shipTo)[0];
    plan.picker = { [origin]: { live: { at: Date.now(), items: [{ name: 'LiveBox', site: 'livebox.example', fees: '$1 per package', storage: '', combining: 'yes', shipping: '$12', sources: ['livebox.example/fees'] }] } } };
    await chrome.storage.local.set({ settings, plan });
  });
  await panel.reload();
  await panel.getByRole('tab', { name: /Plan/ }).click();
  await panel.getByRole('button', { name: 'No, compare other forwarders' }).click();
  await panel.getByText(/Found by AI just now/i).waitFor();
  await panel.screenshot({ path: path.join(SHOTS, 'panel-forwarders-live.png'), fullPage: true });
  await a11y('live forwarder prices');
  await panel.getByRole('button', { name: 'Check again with AI' }).click();
  await panel.getByRole('heading', { name: /^Send this to Anthropic Claude/ }).waitFor();
  const preview = await panel.locator('#app').innerText();
  assert.match(preview, /"storeCountry": "United States"/);
  for (const t of ['Noa', 'Levi', 'Sampletown', 'Harbor', 'NL4821', 'Vinyl', '127.0.0.1:']) assert.ok(!preview.includes(t), `not sent: ${t}`);
  await a11y('live check preview');
  await panel.getByRole('button', { name: 'Cancel' }).click();
  await panel.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    settings.ai = { ...settings.ai, provider: 'none', anthropicKey: '' };
    await chrome.storage.local.set({ settings });
  });
  await panel.reload();
  await panel.getByRole('tab', { name: /Plan/ }).click();
  await panel.getByRole('button', { name: /No, use ShipBridge/ }).click();
  ok('live price check shows its sources and exactly what it would send, with nothing personal');
  await panel.getByRole('button', { name: "No, I'll handle billing myself" }).click();
  await panel.getByRole('button', { name: 'Separately', exact: true }).click();
  const plan = (await panel.evaluate(() => chrome.storage.local.get('plan'))).plan;
  assert.match(plan.shipTo[BASE], /^fwd:/);
  assert.equal(plan.billing[BASE], 'self');
  assert.equal(plan.combine, 'separate');
  await panel.screenshot({ path: path.join(SHOTS, 'panel-plan.png') });
  ok('plan answers saved (forwarder, billing myself, ship separately)');

  // Checkout fill.
  await store.goto(`${BASE}/checkouts/cn/abc`);
  await panel.waitForTimeout(400);
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  await panel.getByText('Suite #NL4821', { exact: true }).waitFor();
  await panel.getByText(/Hopcart will not touch/).waitFor();
  const neverTouch = await panel.locator('.card.safe').innerText();
  for (const t of ['Card number', 'Security code', 'Name on card', 'Discount code or gift card']) assert.ok(neverTouch.includes(t), `listed as untouched: ${t}`);
  // The pre-selected country (Israel) needs an explicit tick to replace.
  const countryBox = panel.getByRole('checkbox', { name: 'Fill Country/Region' });
  assert.equal(await countryBox.isChecked(), false);
  await countryBox.check();
  await panel.screenshot({ path: path.join(SHOTS, 'panel-fill-preview.png'), fullPage: true });
  await a11y('fill preview');
  await fillButton().click();
  // Step 1: only the country is set, then Hopcart looks again and asks.
  await panel.getByText('Country set. Pages often change their boxes for a new country, so check the rest before Hopcart fills them.').waitFor();
  const afterCountry = await store.evaluate(() => ({ country: document.getElementsByName('countryCode')[0].value, email: document.getElementsByName('email')[0].value }));
  assert.deepEqual(afterCountry, { country: 'US', email: '' }, 'only the country was set in step 1');
  ok('country set first; Hopcart stopped and showed the boxes again');
  // Step 2: the rest.
  await fillButton().click();
  await panel.getByRole('heading', { name: 'Filled 9 boxes' }).waitFor();
  await a11y('fill result');
  const page = await store.evaluate(() => ({
    v: Object.fromEntries(['email', 'countryCode', 'firstName', 'lastName', 'address1', 'address2', 'city', 'zone', 'postalCode', 'phone', 'number', 'expiry', 'verification_value', 'name', 'reductions', 'company'].map((n) => [n, document.getElementsByName(n)[0].value])),
    checks: ['marketing', 'save_info', 'ship_std', 'ship_exp', 'billing_same'].map((id) => document.getElementById(id).checked),
    events: window.__events,
    submitted: window.__submitted,
    react: window.__reactChanges,
    outlined: document.querySelectorAll('[data-hopcart-filled]').length,
  }));
  assert.deepEqual(page.v, {
    email: 'noa.levi@example.com', countryCode: 'US', firstName: 'Noa', lastName: 'Levi', address1: '1200 Harbor Blvd', address2: 'Suite #NL4821', city: 'Long Beach', zone: 'CA', postalCode: '90802', phone: '+44 7700 900123',
    number: '', expiry: '', verification_value: '', name: '', reductions: '', company: '',
  });
  assert.deepEqual(page.checks, [false, false, true, false, true], 'no box ticked or unticked');
  assert.deepEqual(page.events, [], 'no clicks, key presses or pointer events on the checkout page');
  assert.equal(page.submitted, false, 'form not submitted');
  assert.ok(page.react >= 1, 'a React-style form noticed the change');
  assert.equal(page.outlined, 10, 'country + 9 boxes outlined');
  assert.equal(await hasBanner(), true, "Hopcart's note is on the page");
  await panel.screenshot({ path: path.join(SHOTS, 'panel-fill-result.png') });
  await store.screenshot({ path: path.join(SHOTS, 'store-checkout-filled.png') });
  ok('checkout filled with the forwarder address; card/discount boxes empty; nothing clicked or submitted');

  // Activity log.
  await panel.getByRole('button', { name: 'Done' }).click();
  await panel.getByRole('tab', { name: /Activity/ }).click();
  await panel.getByText('Set the country on 127.0.0.1. Waiting for you to check the rest of the boxes.').waitFor();
  await panel.getByText(/^Filled 9 boxes on 127\.0\.0\.1 \(.+\)\. Hopcart didn't click or submit anything\.$/).waitFor();
  assert.equal(await panel.getByText(/Nothing was submitted/).count(), 0, "no claim Hopcart can't make");
  await panel.screenshot({ path: path.join(SHOTS, 'panel-activity.png') });
  ok('activity log records the fill');

  // A hostile page: bot-trap boxes, a hidden real country list, a list that
  // reloads the page, a site-wide country picker, locked boxes, look-alike ids.
  await store.goto(`${BASE}/form-hostile.html`);
  await panel.waitForTimeout(400);
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  const notFilled = (await panel.locator('details.card.soft').textContent()) || '';
  const reasons = ['invisible', 'hidden from people', 'not reachable', 'clipped', 'shrunk to nothing', 'off the page', 'in a collapsed area', 'too small to see'];
  for (const why of reasons) assert.ok(notFilled.includes(`Not visible on the page (${why})`), `trap box listed as not visible: ${why}`);
  assert.equal(notFilled.split('Not visible on the page (').length - 1, 9, 'all 9 trap boxes left alone');
  assert.ok(notFilled.includes('Changing it reloads the page'), 'the reloading list is left alone');
  assert.ok(notFilled.includes("The site's own picker"), 'the header country picker is left alone');
  await panel.screenshot({ path: path.join(SHOTS, 'panel-hostile-preview.png'), fullPage: true });
  await a11y('fill preview with hidden and locked boxes');
  // Even if the user ticks every box Hopcart offers:
  await tickAll();
  await fillButton().click();
  await panel.getByText(/^Country set\./).waitFor();
  await tickAll();
  await fillButton().click();
  await panel.getByRole('heading', { name: /^Filled \d+ box/ }).waitFor();
  await panel.getByText(/only takes numbers/).waitFor();
  const hostile = await store.evaluate(() => ({
    v: Object.fromEntries(['email', 'hp_phone', 'hp_name', 'hp_address', 'hp_zip', 'hp_last', 'hp_first', 'hp_city', 'hp_line2', 'hp_post', 'country', 'city', 'address1', 'pincode', 'phone_number', 'state', 'zip_locked', 'inert_addr2', 'locale_country'].map((n) => [n, document.getElementsByName(n)[0].value])),
    promo: document.getElementById('hopcart-banner-host')?.textContent,
    clobber: document.getElementById('__hopcart')?.elements.length,
    events: window.__events,
  }));
  assert.deepEqual(hostile.v, {
    email: 'noa.levi@example.com', hp_phone: '', hp_name: '', hp_address: '', hp_zip: '', hp_last: '', hp_first: '', hp_city: '', hp_line2: '', hp_post: '',
    country: 'US', city: 'Long Beach', address1: '1200 Harbor Blvd, Suite #NL4821', pincode: '90802', phone_number: '12345', state: '', zip_locked: '', inert_addr2: '', locale_country: 'US',
  });
  assert.equal(hostile.promo, 'Store promo banner', "the page's own look-alike element is untouched");
  assert.equal(hostile.clobber, 2);
  assert.deepEqual(hostile.events, [], 'no clicks or key presses');
  assert.equal(await hasBanner(), true);
  assert.ok(!serverLog.some((l) => /\/order$|\/set-locale$/.test(l)), 'nothing sent from the hostile page');
  ok('hostile page: 9 trap boxes, reloading list and site picker left alone; suite kept in line 1; nothing sent');
  await panel.getByRole('button', { name: 'Done' }).click();

  // Reads which boxes Hopcart would treat as hidden on the current page: {name: reason or ''}.
  const scanHidden = () =>
    panel.evaluate(async (tabId) => {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content/formfill.js'] });
      const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => globalThis[Symbol.for('hopcart.page-helpers')].scan() });
      return Object.fromEntries(r.result.fields.map((f) => [f.ref.name, f.hidden || '']));
    }, storeTabId);

  // Trap boxes from the second safety review, next to real layouts that must
  // keep working (floating label, borderless box, inner scrolling area, fixed pop-up).
  // A box merely covered by something isn't treated as hidden: cookie bars,
  // sticky headers and suggestion lists cover real boxes all the time.
  await store.goto(`${BASE}/e2e/tricky-layout.html`);
  const tricky = await scanHidden();
  for (const name of ['email', 'zip', 'city', 'address1', 'region', 'covered']) assert.equal(tricky[name], '', `box ${name} stays fillable`);
  for (const name of ['clip_right', 'clip_poly', 'outside_box', 'far_right', 'transparent', 'tiny_scale']) assert.ok(tricky[name], `trap box ${name} is hidden (${tricky[name]})`);
  ok(`6 more trap boxes left alone (${[...new Set(Object.values(tricky).filter(Boolean))].join(', ')}); real boxes in tricky layouts still fillable`);

  // Real store layouts from the third review: every box must stay fillable.
  const realLayouts = [
    ['sticky-cookie.html', { width: 1000, height: 600 }, 0, ['email', 'first_name', 'last_name', 'address1', 'city', 'zip', 'phone']],
    ['sticky-cookie.html', { width: 1000, height: 600 }, 150, ['email', 'first_name', 'last_name', 'address1', 'city', 'zip', 'phone']],
    ['scroll-modal.html', null, 0, ['email', 'address1', 'city', 'zip', 'phone']],
    ['rtl-wide.html', null, 0, ['email', 'city', 'zip', 'phone']],
    ['wide-fixed.html', { width: 900, height: 800 }, 0, ['email', 'city', 'phone', 'zip']],
    ['masked.html', null, 0, ['phone', 'zip', 'city']],
  ];
  const normalSize = store.viewportSize();
  for (const [page, size, scrollY, names] of realLayouts) {
    if (size) await store.setViewportSize(size);
    await store.goto(`${BASE}/e2e/${page}`);
    if (scrollY) await store.evaluate((y) => window.scrollTo(0, y), scrollY);
    const seen = await scanHidden();
    for (const name of names) assert.equal(seen[name], '', `${page}${scrollY ? ` (scrolled ${scrollY}px)` : ''}: ${name} stays fillable (${seen[name]})`);
    if (size) await store.setViewportSize(normalSize);
  }
  ok('real layouts: cookie bar, sticky header, scrolling pop-up, wide RTL page, fixed-width page and masked boxes all stay fillable');

  // A store's address suggestions open under the box while Hopcart types: the
  // boxes below must still be filled.
  await store.goto(`${BASE}/e2e/suggest-list.html`);
  await panel.waitForTimeout(400);
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  await fillButton().click();
  await panel.getByRole('heading', { name: 'Filled 5 boxes' }).waitFor();
  const suggest = await store.evaluate(() => ['address1', 'address2', 'city', 'zip', 'phone'].map((n) => document.getElementsByName(n)[0].value));
  assert.deepEqual(suggest, ['1200 Harbor Blvd', 'Suite #NL4821', 'Long Beach', '90802', '+44 7700 900123']);
  assert.equal(await store.locator('.pac').count(), 1, "the store's own suggestion list did open");
  await panel.getByRole('button', { name: 'Done' }).click();
  ok("address suggestions opening mid-fill don't stop the boxes below from being filled");

  // A heading with a live countdown changes every second: filling still works.
  await store.goto(`${BASE}/e2e/countdown.html`);
  await panel.waitForTimeout(400);
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  await panel.waitForTimeout(1600); // the countdown ticks at least once
  await fillButton().click();
  await panel.getByRole('heading', { name: 'Filled 2 boxes' }).waitFor();
  await panel.getByRole('button', { name: 'Done' }).click();
  ok('a ticking countdown in the heading does not block filling');

  // A page that tries to send its form when a box changes: Hopcart blocks it and stops.
  await store.goto(`${BASE}/e2e/autosend.html`);
  await panel.waitForTimeout(400);
  await panel.getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  await fillButton().click();
  await panel.getByText('Hopcart stopped filling', { exact: true }).waitFor();
  await a11y('fill stopped by the page');
  await panel.getByText(`The page tried to send the form when the "City" box changed. Hopcart stopped filling and blocked the browser's send, but the page's own code may already have reacted. Check the page before you go on.`).waitFor();
  await panel.waitForTimeout(500);
  const sendPage = await store.evaluate(() => ({ url: location.pathname, attempts: window.__attempts, zip: document.getElementsByName('zip')[0].value, city: document.getElementsByName('city')[0].value, events: window.__events }));
  assert.deepEqual(sendPage, { url: '/e2e/autosend.html', attempts: 1, zip: '', city: 'Long Beach', events: [] });
  assert.ok(!serverLog.includes('GET /sent'), 'the form never left the browser');
  assert.equal(await hasBanner(), true);
  await panel.getByRole('button', { name: 'Done' }).click();
  await panel.getByRole('tab', { name: /Activity/ }).click();
  await panel.getByText(`Filled 5 of 6 boxes on 127.0.0.1, then stopped: the page tried to send the form when "City" changed. Hopcart blocked the browser's send; the page's own code may already have reacted.`).waitFor();
  ok('page that sends itself on change: blocked, stopped at that box, and reported');

  // You press Place order yourself while Hopcart is still typing: the half-filled
  // form is held back, and Hopcart doesn't blame the page.
  await store.goto(`${BASE}/e2e/user-click.html`);
  await panel.waitForTimeout(400);
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  const place = await store.locator('#place').boundingBox();
  await fillButton().click();
  await store.waitForFunction(() => !!document.querySelector('[data-hopcart-filled]'), null, { polling: 10, timeout: 5000 });
  await store.mouse.click(place.x + place.width / 2, place.y + place.height / 2); // one real click, while Hopcart is still typing
  await panel.getByText("Something tried to send the form right after your click or key press. Hopcart stopped filling and blocked the browser's send, but the page's own code may already have reacted. Check the boxes, then press the button yourself.").waitFor();
  await panel.waitForTimeout(400);
  assert.equal(await store.evaluate(() => location.pathname), '/e2e/user-click.html', 'still on the page');
  assert.ok(!serverLog.includes('GET /sent'), 'the half-filled form was not sent');
  await panel.getByRole('button', { name: 'Done' }).click();
  await panel.getByRole('tab', { name: /Activity/ }).click();
  await panel.getByText(/then stopped: something tried to send the form right after your click\. Hopcart blocked the browser's send; the page's own code may already have reacted\.$/).waitFor();
  ok('your own click during the fill: the send is blocked, and Hopcart words it without blaming the page or overclaiming');

  // A page that leaves by itself (form.submit(), which Hopcart can't block):
  // Hopcart must stop and say so, never claim nothing was sent.
  await store.goto(`${BASE}/e2e/autoleave.html`);
  await panel.waitForTimeout(400);
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  await fillButton().click();
  await panel.getByText(/^(The page started to reload|The page reloaded or moved on while Hopcart was filling)$/).waitFor();
  await panel.getByText("Some pages do that by themselves when a box changes. Hopcart didn't click or submit anything. Check the page, then press Fill details again if you need to.").waitFor();
  await store.waitForURL(/\/left\?/);
  assert.equal(serverLog.filter((l) => l === 'GET /left').length, 1, 'the page itself sent its form once');
  await panel.getByRole('button', { name: 'Done' }).click();
  await panel.getByRole('tab', { name: /Activity/ }).click();
  await panel.getByText(/on 127\.0\.0\.1, then (stopped: the page started to reload or leave after ".+" changed\.|the page reloaded or moved on\. Hopcart didn't click or submit anything\. Check the page\.)$/).waitFor();
  assert.equal(await panel.getByText(/Filling \d+ box/).count(), 0, 'no entry left saying "Filling…"');
  assert.equal(await panel.getByText(/Nothing was submitted/).count(), 0);
  ok('page that leaves by itself: Hopcart stops, says the page moved on, and makes no false claim');

  // A page Hopcart has no access to: it can't even see which site it is.
  await store.goto(`http://localhost:${PORT}/products/midnight-static-vinyl`);
  await panel.waitForTimeout(500);
  await panel.getByRole('tab', { name: /Cart/ }).click();
  await panel.getByText("Hopcart can't see this tab.", { exact: false }).first().waitFor();
  await panel.getByRole('button', { name: '+ Add item from this page' }).click();
  await panel.getByRole('heading', { name: "Hopcart can't see this tab yet" }).waitFor();
  await a11y("can't see this tab");
  ok("unallowed site: Hopcart can't see it and explains how to allow it");
  await panel.getByRole('button', { name: 'OK' }).click();

  // Placing the order is the user's job; Hopcart just records it afterwards.
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.getByRole('button', { name: 'I placed this order' }).click();
  await panel.getByLabel('Order number (optional)').fill('#AR10042');
  await a11y('mark as ordered');
  await panel.getByRole('button', { name: 'Yes, mark as ordered' }).click();
  await panel.getByRole('heading', { name: 'Placed orders' }).waitFor();
  await panel.getByText('Order #AR10042').waitFor();
  await panel.screenshot({ path: path.join(SHOTS, 'panel-orders.png'), fullPage: true });
  ok('order recorded after the user says they paid');

  // The safety page is one click away.
  await panel.getByRole('button', { name: 'Never pays for you' }).click();
  await panel.getByRole('heading', { name: 'What Hopcart never does' }).waitFor();
  await panel.screenshot({ path: path.join(SHOTS, 'panel-safety.png') });
  ok('safety page reachable from the header');

  // Store-listing screenshot of the product page too.
  await store.goto(`${BASE}/products/midnight-static-vinyl`);
  await store.screenshot({ path: path.join(SHOTS, 'store-product.png') });

  // Nothing went anywhere but the local test server (no AI, no tracking, no store APIs).
  const outside = netLog.filter((u) => /^https?:/i.test(u) && !['127.0.0.1', 'localhost'].includes(new URL(u).hostname) && !new URL(u).hostname.endsWith('.test'));
  assert.deepEqual(outside, [], 'no request left the test machine');
  ok(`${netLog.length} web requests, all to the local test server`);

  await a11y('checkout with a placed order');
  assert.deepEqual(a11yProblems, [], 'accessibility problems');
  ok(`accessibility: ${a11yScreens} panel screens pass axe (WCAG 2.1 AA and best practice)`);

  console.log(`\nE2E passed: ${results.length} checks.`);
} catch (e) {
  console.error('\nE2E FAILED:', e);
  process.exitCode = 1;
} finally {
  await context.close();
  server.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
}
