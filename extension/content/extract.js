/*
 * Hopcart page helper for product pages. Read-only.
 *
 * Injected only when you press "Add item", only into the tab you're looking
 * at, and only on sites you've allowed. It reads the product's name, price,
 * chosen size/colour and link, and returns them to the side panel, where you
 * check and edit them before anything is saved.
 *
 * It changes nothing on the page and never clicks anything. On Shopify
 * stores it may read the store's public product data (/products/<name>.js)
 * from the same store (never another site), which is a plain read.
 */
(() => {
  'use strict';

  const KEY = Symbol.for('hopcart.page-helpers');
  let NS;
  if (Object.hasOwn(globalThis, KEY)) {
    NS = globalThis[KEY];
  } else {
    NS = Object.create(null);
    Object.defineProperty(globalThis, KEY, { value: NS });
  }
  if (NS.extractReady) return;
  NS.extractReady = true;

  function clean(s, n = 200) {
    const t = String(s ?? '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  }

  function metaContent(key) {
    for (const el of document.querySelectorAll('meta')) {
      const k = el.getAttribute('property') || el.getAttribute('name') || el.getAttribute('itemprop');
      if (k === key) return el.getAttribute('content') || '';
    }
    return '';
  }

  function asArray(v) {
    return Array.isArray(v) ? v : v == null ? [] : [v];
  }

  function typeIs(node, t) {
    return asArray(node?.['@type']).some((x) => String(x).toLowerCase() === t.toLowerCase());
  }

  /** All schema.org Product / ProductGroup objects in JSON-LD blocks. */
  function jsonLdProducts() {
    const out = [];
    const visit = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 6) return;
      if (Array.isArray(node)) {
        for (const n of node) visit(n, depth + 1);
        return;
      }
      if (typeIs(node, 'Product') || typeIs(node, 'ProductGroup')) out.push(node);
      if (node['@graph']) visit(node['@graph'], depth + 1);
      if (node.mainEntity) visit(node.mainEntity, depth + 1);
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        visit(JSON.parse(s.textContent || ''), 0);
      } catch {
        /* ignore broken JSON-LD */
      }
    }
    return out;
  }

  function firstOffer(product) {
    const offers = [...asArray(product.offers)];
    for (const v of asArray(product.hasVariant)) offers.push(...asArray(v?.offers));
    for (const o of offers) {
      if (!o || typeof o !== 'object') continue;
      const price = o.price ?? o.lowPrice ?? o.priceSpecification?.price;
      if (price != null && price !== '') {
        return { price, currency: o.priceCurrency || o.priceSpecification?.priceCurrency || '', availability: String(o.availability || '') };
      }
    }
    return null;
  }

  function imageOf(v) {
    const first = asArray(v)[0];
    if (!first) return '';
    return typeof first === 'string' ? first : first.url || first.contentUrl || '';
  }

  function isShopify() {
    if (document.querySelector('meta[name="shopify-digital-wallet"], meta[name="shopify-checkout-api-token"], link[href*="cdn.shopify.com"], script[src*="cdn.shopify.com"]')) return true;
    return !!document.querySelector('link[href*="/cdn/shop/"], script[src*="/cdn/shop/"], img[src*="/cdn/shop/"]');
  }

  function productForm() {
    return (
      document.querySelector('form[action*="/cart/add"]') ||
      Array.from(document.querySelectorAll('form')).find((f) => /add to (cart|bag|basket)/i.test(f.textContent || '')) ||
      null
    );
  }

  function labelFor(control) {
    if (control.labels && control.labels.length) return clean(control.labels[0].textContent, 40);
    const fs = control.closest('fieldset');
    const legend = fs && fs.querySelector('legend');
    if (legend) return clean(legend.textContent, 40);
    return clean(control.getAttribute('aria-label') || control.getAttribute('name') || '', 40);
  }

  /** "Size: S / Color: Black" from the visible product form, if any. */
  function selectedOptions() {
    const form = productForm();
    if (!form) return '';
    const parts = [];
    for (const sel of form.querySelectorAll('select')) {
      if (sel.name === 'id' || sel.name === 'quantity' || /quantity|qty/i.test(sel.name || '')) continue;
      const o = sel.options[sel.selectedIndex];
      if (!o || !o.value) continue;
      const name = labelFor(sel).replace(/[:*]+$/, '');
      parts.push(name ? `${name}: ${clean(o.text, 40)}` : clean(o.text, 40));
    }
    const radioGroups = new Set();
    for (const r of form.querySelectorAll('input[type="radio"]:checked')) {
      if (radioGroups.has(r.name)) continue;
      radioGroups.add(r.name);
      const fs = r.closest('fieldset');
      const legend = fs && fs.querySelector('legend');
      const groupName = legend ? clean(legend.textContent, 30).replace(/[:*]+$/, '') : '';
      const own = r.labels && r.labels.length ? clean(r.labels[0].textContent, 40) : clean(r.value, 40);
      if (own) parts.push(groupName ? `${groupName}: ${own}` : own);
    }
    return parts.join(' / ').slice(0, 120);
  }

  function selectedVariantId() {
    try {
      const v = new URL(location.href).searchParams.get('variant');
      if (v) return v;
    } catch {
      /* ignore */
    }
    const form = productForm();
    const idEl = form && form.querySelector('[name="id"]');
    return idEl ? String(idEl.value || '') : '';
  }

  async function shopifyProduct() {
    const m = location.pathname.match(/\/products\/([^/?#]+)/);
    if (!m) return null;
    try {
      // Always this store's own address, even if the page sets a <base> URL.
      const res = await fetch(new URL(`/products/${m[1]}.js`, location.origin), { credentials: 'same-origin', redirect: 'error', headers: { Accept: 'application/json' } });
      if (!res.ok || new URL(res.url || location.origin).origin !== location.origin) return null;
      const p = await res.json();
      const wanted = selectedVariantId();
      const variants = Array.isArray(p.variants) ? p.variants : [];
      const v = variants.find((x) => String(x.id) === wanted) || variants.find((x) => x.available) || variants[0];
      return {
        title: clean(p.title),
        variant: v && v.title && v.title !== 'Default Title' ? clean(v.title, 80) : '',
        price: v && Number.isFinite(Number(v.price)) ? Number(v.price) / 100 : null,
        available: v ? v.available !== false : true,
        image: typeof p.featured_image === 'string' ? p.featured_image : '',
      };
    } catch {
      return null;
    }
  }

  const OLD_PRICE = 's, del, strike, [class*="compare" i], [class*="was-price" i], [class*="old-price" i]';

  /** Text of an element without its struck-through "was" prices (reads a copy). */
  function textWithoutOldPrices(el) {
    const copy = el.cloneNode(true);
    for (const n of copy.querySelectorAll(OLD_PRICE)) n.remove();
    return clean(copy.textContent, 40);
  }

  function priceFromPage() {
    const el = document.querySelector('[itemprop="price"]');
    if (el) return el.getAttribute('content') || el.textContent || '';
    const h1 = document.querySelector('h1');
    const scope = (h1 && (h1.closest('section, main, article, form') || h1.parentElement)) || document.body;
    if (!scope) return '';
    for (const cand of scope.querySelectorAll('[class*="price" i]')) {
      if (cand.closest(OLD_PRICE)) continue;
      const t = textWithoutOldPrices(cand);
      if (/\d/.test(t)) return t;
    }
    return '';
  }

  /** Read product details. Changes nothing. */
  async function extract() {
    const out = { url: location.href, origin: location.origin, title: '', variant: '', price: '', currency: '', image: '', platform: '', available: true, sources: [] };

    const ld = jsonLdProducts()[0];
    if (ld) {
      out.title = clean(ld.name);
      const offer = firstOffer(ld);
      if (offer) {
        out.price = offer.price;
        out.currency = String(offer.currency || '').toUpperCase();
        if (/OutOfStock|SoldOut/i.test(offer.availability)) out.available = false;
      }
      out.image = imageOf(ld.image);
      out.sources.push('structured data');
    }

    if (!out.title) out.title = clean(metaContent('og:title'));
    if (out.price === '' || out.price == null) out.price = metaContent('product:price:amount') || metaContent('og:price:amount') || '';
    if (!out.currency) out.currency = String(metaContent('product:price:currency') || metaContent('og:price:currency') || metaContent('priceCurrency') || '').toUpperCase();
    if (!out.image) out.image = metaContent('og:image');

    if (isShopify()) {
      out.platform = 'shopify';
      const sp = await shopifyProduct();
      if (sp) {
        if (sp.title) out.title = sp.title;
        if (sp.variant) out.variant = sp.variant;
        if (sp.price != null) out.price = sp.price;
        out.available = sp.available;
        if (!out.image && sp.image) out.image = sp.image;
        out.sources.push('store product data');
      }
    }

    if (!out.variant) out.variant = selectedOptions();
    if (!out.title) out.title = clean(document.querySelector('h1')?.textContent || document.title);
    if (out.price === '' || out.price == null) {
      out.price = priceFromPage();
      if (out.price) out.sources.push('page text');
    }
    out.priceText = String(out.price ?? '');
    out.storeName = clean(metaContent('og:site_name'), 60);
    return out;
  }

  NS.extract = extract;
})();
