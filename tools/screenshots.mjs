// Makes the store-listing images from the real extension (test build) running
// on fictional demo stores, with fictional personal details.
//   store/listing/screenshot-1..5.png  (1280x800)
//   store/listing/promo-small.png      (440x280)
//   store/listing/promo-marquee.png    (1400x560)
//   docs/img/og.jpg                    (1200x630, the website's link preview)

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DEMO = path.join(ROOT, 'test/demo');
const EXT = process.env.HOPCART_DIST ? path.join(path.resolve(process.env.HOPCART_DIST), 'hopcart-test') : path.join(ROOT, 'dist/hopcart-test');
const OUT = path.join(ROOT, 'store/listing');
const RAW = path.join(OUT, 'raw');
fs.mkdirSync(RAW, { recursive: true });

const teeJson = { title: 'Static Logo Tee', variants: [{ id: 5001, title: 'XS', price: 3800 }, { id: 5002, title: 'S', price: 3800 }] };
const server = http.createServer((req, res) => {
  const host = (req.headers.host || '').split(':')[0];
  const p = new URL(req.url, 'http://x').pathname;
  const routes = {
    'aurora-records.test': { '/products/midnight-static-signed-vinyl': 'vinyl.html', '/checkouts/cn/demo': 'checkout.html' },
    'northwind-supply.test': { '/products/static-logo-tee': 'tee.html' },
  };
  if (host === 'northwind-supply.test' && p === '/products/static-logo-tee.js') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(teeJson));
    return;
  }
  const file = routes[host]?.[p];
  if (!file) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(fs.readFileSync(path.join(DEMO, file)));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const AURORA = `http://aurora-records.test:${PORT}`;
const NORTHWIND = `http://northwind-supply.test:${PORT}`;

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hopcart-shots-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: process.env.CHROME_PATH || undefined,
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--host-resolver-rules=MAP *.test 127.0.0.1', '--force-device-scale-factor=1'],
  viewport: { width: 1280, height: 800 },
});

const now = Date.now();
const demoState = {
  onboarded: true,
  profile: { firstName: 'Noa', lastName: 'Levi', email: 'noa.levi@example.com', phone: '+44 7700 900123' },
  home: { line1: '1 Sample Street', line2: 'Apt 4', city: 'Sampletown', region: 'Sample District', postal: '0000000', country: 'IL' },
  forwarders: [{ id: 'fwd_demo', label: 'ShipBridge', line1: '1200 Harbor Blvd', line2: 'Suite #NL4821', city: 'Long Beach', region: 'CA', postal: '90802', country: 'US' }],
  settings: { country: 'IL', dutyFreeLimit: 75, dutyFreeCurrency: 'USD', customsNote: '', deadline: '2027-02-15', ai: { provider: 'none', geminiKey: '', geminiModel: '', anthropicKey: '', anthropicModel: 'claude-haiku-5-5', confirmEachSend: true } },
  cart: [
    { id: 'i1', origin: AURORA, storeName: 'Aurora Records', title: 'Midnight Static – Signed Vinyl (Cover 2)', variant: 'Format: LP', price: 33, currency: 'USD', qty: 1, url: `${AURORA}/products/midnight-static-signed-vinyl`, platform: '', status: 'active', addedAt: now - 3600e3 },
    { id: 'i2', origin: AURORA, storeName: 'Aurora Records', title: 'Tour Poster (18×24)', variant: '', price: 12, currency: 'USD', qty: 1, url: `${AURORA}/products/tour-poster`, platform: '', status: 'active', addedAt: now - 3500e3 },
    { id: 'i3', origin: NORTHWIND, storeName: 'Northwind Supply', title: 'Static Logo Tee', variant: 'S', price: 38, currency: 'USD', qty: 1, url: `${NORTHWIND}/products/static-logo-tee`, platform: 'shopify', status: 'active', addedAt: now - 3000e3 },
  ],
  plan: { answers: {}, shipTo: { [AURORA]: 'fwd:fwd_demo', [NORTHWIND]: 'fwd:fwd_demo' }, billing: { [AURORA]: 'self' }, combine: '', aiQuestions: [], aiAt: 0 },
  orders: [],
  activity: [
    { ts: now - 3000e3, kind: 'cart', text: 'Added "Static Logo Tee" from northwind-supply.test to your list.', origin: NORTHWIND },
    { ts: now - 3500e3, kind: 'cart', text: 'Added "Tour Poster (18×24)" from aurora-records.test to your list.', origin: AURORA },
    { ts: now - 3600e3, kind: 'cart', text: 'Added "Midnight Static – Signed Vinyl (Cover 2)" from aurora-records.test to your list.', origin: AURORA },
  ],
};

const raw = {};
try {
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const store = await context.newPage();
  await store.goto(`${AURORA}/products/midnight-static-signed-vinyl`);
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 400, height: 800 });
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  await panel.evaluate((s) => chrome.storage.local.set(s), demoState);
  const tabId = await panel.evaluate(async () => (await chrome.tabs.query({})).find((t) => /aurora-records/.test(t.url || ''))?.id);
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?target=${tabId}`);
  const shot = async (name, page) => {
    const p = path.join(RAW, `${name}.png`);
    await page.screenshot({ path: p });
    raw[name] = p;
  };

  // 1. Safety
  await panel.getByRole('button', { name: 'Never pays for you' }).click();
  await panel.getByRole('heading', { name: 'What Hopcart never does' }).waitFor();
  await panel.evaluate(() => document.querySelector('h2:nth-of-type(2)')?.scrollIntoView());
  await shot('panel-safety', panel);
  await shot('page-vinyl', store);
  await panel.getByRole('button', { name: 'Back' }).click();

  // 2. Cart
  await panel.getByRole('tab', { name: /Cart/ }).click();
  await shot('panel-cart', panel);

  // 3. Plan
  await store.goto(`${NORTHWIND}/products/static-logo-tee`);
  await panel.waitForTimeout(300);
  await panel.getByRole('tab', { name: /Plan/ }).click();
  await panel.evaluate(() => {
    const el = [...document.querySelectorAll('.card.q')].find((c) => c.textContent.includes('together or separately'));
    if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 330);
  });
  await shot('panel-plan', panel);
  await shot('page-tee', store);

  // 4. Fill preview on the demo checkout
  await store.goto(`${AURORA}/checkouts/cn/demo`);
  await panel.waitForTimeout(300);
  await panel.getByRole('tab', { name: /Checkout/ }).click();
  await panel.locator('.card', { hasText: 'Aurora Records' }).getByRole('button', { name: 'Fill details on this page' }).click();
  await panel.getByRole('heading', { name: /Check what Hopcart will type/ }).waitFor();
  await panel.getByRole('checkbox', { name: 'Fill Country/Region' }).check();
  await panel.evaluate(() => window.scrollTo(0, 0));
  await shot('panel-preview', panel);
  await shot('page-checkout', store);

  // 5. Fill result
  await panel.getByRole('button', { name: /Fill \d+ ticked box/ }).click();
  // Country first, then Hopcart looks again before filling the rest.
  await panel.getByText(/^Country set\./).waitFor();
  await panel.getByRole('button', { name: /Fill \d+ ticked box/ }).click();
  await panel.getByRole('heading', { name: /Filled \d+ box/ }).waitFor();
  await shot('panel-result', panel);
  await shot('page-filled', store);
} finally {
  await context.close();
}

// ---- compose listing images (rendered by Chrome for good typography) ----
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: false, args: ['--headless=new', '--force-device-scale-factor=1'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const b64 = (p) => `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
const icon = b64(path.join(ROOT, 'extension/icons/icon128.png'));

const slides = [
  ['screenshot-1', 'Never pays for you', 'Hopcart fills boring checkout boxes. It never clicks, submits, places orders or pays. You do that yourself.', 'page-vinyl', 'panel-safety'],
  ['screenshot-2', 'One list across stores', "Save items from any store, even ones that don't ship to your country. You check every detail before it's saved.", 'page-vinyl', 'panel-cart'],
  ['screenshot-3', 'Plan with a few quick questions', 'Forwarder or home? One box or separate? Hopcart compares your totals with your duty-free limit.', 'page-tee', 'panel-plan'],
  ['screenshot-4', 'See every value before it is typed', 'Only the boxes you tick get filled. Card, password and discount boxes are never touched.', 'page-checkout', 'panel-preview'],
  ['screenshot-5', "Filled boxes are outlined. Then it's your turn.", 'Check the page, choose shipping, and pay with Google Pay or your card yourself. Every fill is logged.', 'page-filled', 'panel-result'],
];

for (const [name, title, sub, pg, pn] of slides) {
  await page.setContent(`<!doctype html><html><body style="margin:0;width:1280px;height:800px;display:flex;overflow:hidden;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:linear-gradient(135deg,#ecfdf5 0%,#f0f9ff 100%)">
    <div style="width:880px;padding:42px 40px 0 44px;box-sizing:border-box">
      <div style="display:flex;align-items:center;gap:10px;color:#0f766e;font-weight:700;font-size:16px;letter-spacing:.02em"><img src="${icon}" style="width:28px;height:28px">Hopcart</div>
      <div style="font-size:36px;font-weight:800;color:#0f172a;line-height:1.15;margin-top:14px">${title}</div>
      <div style="font-size:18px;color:#334155;margin-top:10px;max-width:780px;line-height:1.4">${sub}</div>
      <img src="${b64(raw[pg])}" style="margin-top:26px;width:800px;border-radius:12px;box-shadow:0 18px 40px rgba(15,23,42,.18);border:1px solid #e2e8f0;display:block">
    </div>
    <div style="width:400px;height:800px;box-shadow:-10px 0 30px rgba(15,23,42,.14);background:#fff;flex:none"><img src="${b64(raw[pn])}" style="width:400px;height:800px;display:block"></div>
  </body></html>`);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}

await page.setViewportSize({ width: 440, height: 280 });
await page.setContent(`<!doctype html><html><body style="margin:0;width:440px;height:280px;overflow:hidden;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:linear-gradient(135deg,#14b8a6,#0f5e59);color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 34px;box-sizing:border-box">
  <div style="display:flex;align-items:center;gap:14px"><img src="${icon}" style="width:64px;height:64px;filter:drop-shadow(0 4px 10px rgba(0,0,0,.25))"><div style="font-size:40px;font-weight:800">Hopcart</div></div>
  <div style="font-size:21px;font-weight:700;margin-top:16px;line-height:1.25">Shop stores that don't ship to you.</div>
  <div style="font-size:16px;margin-top:6px;opacity:.92">Fills the boring boxes. Never pays for you.</div>
</body></html>`);
await page.screenshot({ path: path.join(OUT, 'promo-small.png') });

await page.setViewportSize({ width: 1400, height: 560 });
await page.setContent(`<!doctype html><html><body style="margin:0;width:1400px;height:560px;overflow:hidden;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:linear-gradient(135deg,#14b8a6,#0f5e59);color:#fff;display:flex;align-items:center;gap:40px;padding:0 70px;box-sizing:border-box">
  <div style="flex:1">
    <div style="display:flex;align-items:center;gap:16px"><img src="${icon}" style="width:80px;height:80px"><div style="font-size:54px;font-weight:800">Hopcart</div></div>
    <div style="font-size:34px;font-weight:800;margin-top:22px;line-height:1.2">Buy from stores that don't ship to you.</div>
    <div style="font-size:21px;margin-top:12px;opacity:.95;line-height:1.4">One list across stores, a quick shipping plan, and checkout boxes filled after you approve them. You always pay yourself.</div>
  </div>
  <img src="${b64(raw['panel-preview'])}" style="width:300px;border-radius:14px;box-shadow:0 18px 40px rgba(0,0,0,.3);margin-top:120px">
</body></html>`);
await page.screenshot({ path: path.join(OUT, 'promo-marquee.png') });

// Link preview for the website (shown when someone shares the link).
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<!doctype html><html><body style="margin:0;width:1200px;height:630px;overflow:hidden;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:linear-gradient(135deg,#14b8a6,#0f5e59);color:#fff;display:flex;align-items:center;gap:40px;padding:0 64px;box-sizing:border-box">
  <div style="flex:1">
    <div style="display:flex;align-items:center;gap:16px"><img src="${icon}" style="width:76px;height:76px"><div style="font-size:52px;font-weight:800">Hopcart</div></div>
    <div style="font-size:36px;font-weight:800;margin-top:22px;line-height:1.2">Buy from stores that don't ship to you.</div>
    <div style="font-size:22px;margin-top:14px;opacity:.95;line-height:1.4">One list across stores, a quick shipping plan, and checkout boxes filled after you approve them. You always pay yourself.</div>
  </div>
  <div style="width:290px;height:560px;overflow:hidden;border-radius:14px;box-shadow:0 18px 40px rgba(0,0,0,.3);align-self:flex-end;margin-bottom:0;background:#fff"><img src="${b64(raw['panel-preview'])}" style="width:290px;display:block"></div>
</body></html>`);
await page.screenshot({ path: path.join(ROOT, 'docs', 'img', 'og.jpg'), type: 'jpeg', quality: 88 });
await browser.close();
server.close();
fs.rmSync(userDataDir, { recursive: true, force: true });
console.log('Listing images written to', OUT);
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.png')) console.log(' ', f);
