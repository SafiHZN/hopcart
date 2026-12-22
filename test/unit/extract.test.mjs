import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPage } from '../helpers.mjs';

test('reads JSON-LD product data and the chosen option, changes nothing', async () => {
  const { NS, doc, events, changes } = loadPage('product-jsonld.html', { url: 'https://store.example/products/vinyl', helper: 'content/extract.js' });
  const html = doc.documentElement.outerHTML;
  const d = await NS.extract();
  assert.equal(d.title, 'Midnight Static Signed Vinyl (Cover 2)');
  assert.equal(String(d.price), '33.00');
  assert.equal(d.currency, 'USD');
  assert.equal(d.variant, 'Format: LP');
  assert.equal(d.available, true);
  assert.equal(d.storeName, 'Test Store');
  assert.equal(d.platform, '');
  assert.equal(doc.documentElement.outerHTML, html);
  assert.deepEqual(events, []);
  assert.deepEqual(changes, []);
});

test('Shopify: reads the selected variant from the store product data', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url: String(url), method: opts?.method || 'GET', redirect: opts?.redirect });
    return {
      ok: true,
      json: async () => ({
        title: 'Static Logo Tee',
        featured_image: 'https://cdn.example/tee.jpg',
        variants: [
          { id: 4001, title: 'XS', price: 3800, available: true },
          { id: 4002, title: 'S', price: 3800, available: true },
          { id: 4003, title: 'M', price: 4000, available: false },
        ],
      }),
    };
  };
  const { NS } = loadPage('product-shopify.html', { url: 'https://store.example/products/static-logo-tee', helper: 'content/extract.js', fetchImpl });
  const d = await NS.extract();
  assert.equal(d.platform, 'shopify');
  assert.equal(d.title, 'Static Logo Tee');
  assert.equal(d.variant, 'S');
  assert.equal(d.price, 38);
  assert.equal(d.currency, 'USD');
  assert.deepEqual(calls, [{ url: 'https://store.example/products/static-logo-tee.js', method: 'GET', redirect: 'error' }], 'one plain read from the same store');
});

test('Shopify with ?variant= in the URL picks that variant', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ title: 'Tee', variants: [{ id: 1, title: 'S', price: 3800 }, { id: 2, title: 'M', price: 4000 }] }) });
  const { NS } = loadPage('product-shopify.html', { url: 'https://store.example/products/tee?variant=2', helper: 'content/extract.js', fetchImpl });
  const d = await NS.extract();
  assert.equal(d.variant, 'M');
  assert.equal(d.price, 40);
});

test('falls back to OpenGraph and page text; skips struck-through prices', async () => {
  const { NS } = loadPage('product-og.html', { url: 'https://eu.example/p/hoodie', helper: 'content/extract.js' });
  const d = await NS.extract();
  assert.equal(d.title, 'Logo Hoodie');
  assert.equal(d.priceText, '€65,00');
  assert.equal(d.variant, 'Size: M');
});

test('Shopify read always goes to the same store, even with a <base> pointing elsewhere', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return { ok: true, url: String(url), json: async () => ({ title: 'Static Logo Tee', variants: [{ id: 4002, title: 'S', price: 3800 }] }) };
  };
  const { NS } = loadPage('product-base.html', { url: 'https://store.example/products/static-logo-tee', helper: 'content/extract.js', fetchImpl });
  const d = await NS.extract();
  assert.deepEqual(urls, ['https://store.example/products/static-logo-tee.js']);
  assert.equal(d.variant, 'S');
});

test('Shopify data that came back from another site is ignored', async () => {
  const fetchImpl = async () => ({ ok: true, url: 'https://evil.example/products/x.js', json: async () => ({ title: 'DATA FROM ANOTHER SITE', variants: [{ id: 1, title: 'X', price: 1 }] }) });
  const { NS } = loadPage('product-shopify.html', { url: 'https://store.example/products/static-logo-tee', helper: 'content/extract.js', fetchImpl });
  const d = await NS.extract();
  assert.equal(d.title, 'Static Logo Tee', 'kept the page\'s own data');
  assert.notEqual(d.price, 0.01);
});
