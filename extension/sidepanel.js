// Hopcart side panel. Everything Hopcart does starts from a button here.
// Page helpers (content/*.js) are injected only into the tab you're looking
// at, only after you press a button, and only on sites you've allowed.

import { loadState, saveKeys, logActivity, updateActivity, closeStalePending, wipeAll, redactedForExport, mergeDefaults } from './lib/store.js';
import { storesInCart, buildNotes, addressLine, forwarderShortLabel } from './lib/rules.js';
import { allQuestions, applyAnswer, destinationFor, billingFor, checklistFor, declarationLines, effectText, undoAnswers } from './lib/plan.js';
import { PROVIDERS, askAI, testProvider, buildRequest, buildLiveRequest, askLivePrices, liveStatus } from './lib/ai.js';
import { FACTS } from './lib/forwarder-facts.js';
import { WEIGHTS, routeFacts, pickerContext, compareForwarders, feeText } from './lib/picker.js';
import { proposeFills, fillsFromRows, approvedStillMatch, KIND_LABELS, SECTION_LABELS } from './lib/fill-plan.js';
import { COUNTRIES, countryName } from './lib/countries.js';
import { uid, hostOf, originOf, clampStr, parsePrice, formatMoney, currencyFromText, timeAgo, isCurrencyCode, round2, formatDate } from './lib/util.js';
import { h, clear, inputRow, textareaRow, selectRow, btn, icon, statusLine } from './lib/ui.js';
import { TEST_MODE } from './lib/flags.js';

const VERSION = chrome.runtime.getManifest().version;
// Shown as text: the panel has no links out, and the safety scan keeps it that way.
const PRIVACY_URL = `${chrome.runtime.getManifest().homepage_url}privacy.html`;
const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const CURRENCIES = ['USD', 'EUR', 'GBP', 'ILS', 'CAD', 'AUD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'NZD', 'KRW', 'INR', 'HKD', 'SGD', 'MXN', 'BRL'];
const TABS = [
  ['cart', 'Cart'],
  ['plan', 'Plan'],
  ['checkout', 'Checkout'],
  ['activity', 'Activity'],
  ['settings', 'Settings'],
];

// The only four things the side panel ever asks a page helper to do.
// Each runs in the page's isolated extension world, in the top frame only.
const PAGE = {
  extract: () => globalThis[Symbol.for('hopcart.page-helpers')].extract(),
  scan: () => globalThis[Symbol.for('hopcart.page-helpers')].scan(),
  fill: (fills, expect) => globalThis[Symbol.for('hopcart.page-helpers')].fill(fills, expect),
  clearMarks: () => globalThis[Symbol.for('hopcart.page-helpers')].clearMarks(),
};

let S = null; // saved state (see lib/store.js)
let myWindowId = null;
const ui = { tab: 'cart', overlay: null, busy: '', aiProgress: null, lastViewKey: '', focusTab: '' };
const site = { tabId: null, url: null, origin: null, allowed: false, https: true };

// ---------- saving ----------

async function persist(...keys) {
  try {
    await saveKeys(S, keys);
  } catch (e) {
    toast(`Couldn't save: ${e?.message || e}`);
  }
}

// ---------- the tab you're looking at ----------

async function refreshSite() {
  let tab = null;
  try {
    if (TEST_MODE && params.get('target')) tab = await chrome.tabs.get(Number(params.get('target')));
    else [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    tab = null;
  }
  site.tabId = tab?.id ?? null;
  // Chrome only tells Hopcart a tab's address if you allowed that site, or
  // just clicked the Hopcart icon on it. Otherwise this stays empty.
  site.url = tab?.url || null;
  const origin = originOf(site.url);
  site.https = !origin || origin.startsWith('https:') || TEST_MODE;
  site.origin = origin && site.https ? origin : null;
  site.allowed = site.origin ? await chrome.permissions.contains({ origins: [`${site.origin}/*`] }) : false;
}

function viewSiteBar() {
  if (site.url && !site.origin) {
    return h('div', { class: 'sitebar off', id: 'sitebar' }, icon('lock'), h('span', { class: 'grow', text: site.https ? 'Hopcart works on online store pages only.' : 'Hopcart only works on secure (https) store pages.' }));
  }
  if (!site.origin) {
    return h(
      'div',
      { class: 'sitebar off', id: 'sitebar' },
      icon('lock'),
      h('span', { class: 'grow', text: "Hopcart can't see this tab. To use it on a store page, click the Hopcart icon in your browser's toolbar while you're on it." })
    );
  }
  if (site.allowed) {
    return h('div', { class: 'sitebar ok', id: 'sitebar' }, icon('check'), h('span', { class: 'grow' }, 'On ', h('strong', { text: hostOf(site.origin) }), ' · allowed'));
  }
  return h(
    'div',
    { class: 'sitebar', id: 'sitebar' },
    icon('lock'),
    h('span', { class: 'grow' }, 'On ', h('strong', { text: hostOf(site.origin) }), ' · this visit only'),
    btn('Allow always', () => requestSite(site.origin, null), { small: true })
  );
}

function renderSiteBar() {
  const old = document.getElementById('sitebar');
  if (old) old.replaceWith(viewSiteBar());
}

let siteTimer = 0;
function refreshSiteSoon() {
  clearTimeout(siteTimer);
  siteTimer = setTimeout(async () => {
    await refreshSite();
    renderSiteBar();
  }, 150);
}

/** Ask Chrome for permission on one store. Must run straight from a click. */
function requestSite(origin, then) {
  chrome.permissions.request({ origins: [`${origin}/*`] }).then(
    async (granted) => {
      if (granted) {
        logActivity(S, 'site', `You allowed Hopcart on ${hostOf(origin)}.`, origin);
        await persist('activity');
        await refreshSite();
        ui.overlay = null;
        render();
        if (then?.type === 'add') startAddItem();
        if (then?.type === 'fill') startFill(then.storeOrigin);
      } else {
        toast(`Not allowed. Hopcart won't read ${hostOf(origin)}.`);
      }
    },
    () => toast("Your browser didn't allow that request.")
  );
}

/**
 * Run one of the PAGE functions in a tab's top frame (never inside frames
 * such as payment boxes). With documentId, only in that exact page load:
 * if the page reloaded or moved on, this fails instead of running.
 */
async function runInTab(tabId, file, func, args = [], documentId = null) {
  const target = documentId ? { tabId, documentIds: [documentId] } : { tabId };
  await chrome.scripting.executeScript({ target, files: [file] });
  const res = await chrome.scripting.executeScript({ target, func, args });
  return { result: res?.[0]?.result, documentId: res?.[0]?.documentId || null };
}

function friendlyInjectError(e) {
  const m = String(e?.message || e);
  if (/Cannot access|permission|host/i.test(m)) return "Hopcart can't read this page. Allow the site, or click the Hopcart icon while you're on it.";
  if (/No tab|closed/i.test(m)) return 'That tab is closed.';
  if (/chrome:\/\/|extensions gallery|webstore/i.test(m)) return "Your browser doesn't let extensions work on this page.";
  return `Something went wrong reading the page (${clampStr(m, 120)}).`;
}

function openUrl(url) {
  const o = originOf(url);
  if (!o || (!o.startsWith('https:') && !TEST_MODE)) return;
  chrome.tabs.create({ url });
}

// ---------- toast ----------

let toastEl = null;
let toastTimer = 0;
function toast(text) {
  if (toastEl) toastEl.remove();
  toastEl = h('div', { class: 'toast', 'aria-hidden': 'true', text });
  document.body.append(toastEl);
  const live = document.getElementById('live');
  if (live) {
    live.textContent = '';
    setTimeout(() => (live.textContent = text), 30);
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl?.remove();
    toastEl = null;
  }, 3000);
}

// ---------- rendering ----------

// The panel is redrawn after each change. These keep keyboard focus where it
// was (or move it to the new view's heading), so keyboard and screen-reader
// users don't lose their place.
const FOCUSABLE = 'button, input, select, textarea, summary, a[href]';

function focusKeyOf(el) {
  const label = el.labels?.[0]?.textContent || '';
  const own = el.tagName === 'BUTTON' || el.tagName === 'SUMMARY' ? el.textContent || '' : '';
  return [el.tagName, el.type || '', el.getAttribute('role') || '', el.getAttribute('aria-label') || '', el.name || '', el.id && !/^f\d+$/.test(el.id) ? el.id : '', label.trim(), own.trim()].join('|');
}

function rememberFocus() {
  const el = document.activeElement;
  if (!el || el === document.body || !app.contains(el)) return null;
  const key = focusKeyOf(el);
  const same = [...app.querySelectorAll(FOCUSABLE)].filter((n) => focusKeyOf(n) === key);
  return { key, index: Math.max(0, same.indexOf(el)) };
}

function restoreFocus(saved, viewChanged) {
  if (ui.focusTab) {
    document.getElementById(`tab-${ui.focusTab}`)?.focus();
    ui.focusTab = '';
    return;
  }
  if (saved && !viewChanged) {
    const same = [...app.querySelectorAll(FOCUSABLE)].filter((n) => focusKeyOf(n) === saved.key);
    const el = same[saved.index] || same[0];
    if (el) {
      el.focus({ preventScroll: true });
      return;
    }
  }
  if (viewChanged && document.hasFocus()) {
    const head = app.querySelector('.view h2, .onboard h1') || app.querySelector('.view');
    if (head) {
      head.setAttribute('tabindex', '-1');
      head.focus({ preventScroll: true });
    }
  }
}

function render() {
  if (!S) return;
  const key = `${S.onboarded}|${ui.tab}|${ui.overlay?.type || ''}`;
  const keepScroll = key === ui.lastViewKey;
  const y = window.scrollY;
  const saved = rememberFocus();
  clear(app);
  if (!S.onboarded) {
    app.append(viewOnboarding());
  } else {
    app.append(viewHeader(), viewSiteBar());
    if (ui.overlay) app.append(h('section', { class: 'view' }, viewOverlay()));
    else {
      const panel = viewTab();
      panel.id = 'panel';
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', `tab-${ui.tab}`);
      app.append(viewTabs(), panel);
    }
    app.append(viewFooter());
  }
  const viewChanged = !!ui.lastViewKey && key !== ui.lastViewKey;
  ui.lastViewKey = key;
  window.scrollTo(0, keepScroll ? y : 0);
  restoreFocus(saved, viewChanged);
}

function viewHeader() {
  return h(
    'header',
    { class: 'top' },
    h('h1', { class: 'brand' }, h('img', { src: 'icons/icon32.png', alt: '' }), 'Hopcart'),
    h('button', { type: 'button', class: 'safe-pill', title: 'What Hopcart does and never does', onClick: () => { ui.overlay = { type: 'safety' }; render(); } }, icon('shield'), 'Never pays for you')
  );
}

function viewFooter() {
  return h('footer', { class: 'safety' }, icon('shield'), 'Hopcart never clicks, submits, orders or pays.');
}

function viewTabs() {
  const activeCount = S.cart.filter((i) => i.status !== 'ordered').length;
  const qs = activeCount ? allQuestions(S) : [];
  const open = qs.filter((q) => !isAnswered(q)).length;
  const go = (id) => {
    ui.tab = id;
    ui.focusTab = id;
    render();
  };
  const onKey = (e) => {
    const focused = TABS.findIndex(([id]) => `tab-${id}` === e.target.id);
    const i = focused >= 0 ? focused : TABS.findIndex(([id]) => id === ui.tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    go(TABS[(next + TABS.length) % TABS.length][0]);
  };
  return h(
    'nav',
    { class: 'tabs', role: 'tablist', 'aria-label': 'Hopcart sections', onKeydown: onKey },
    TABS.map(([id, label]) =>
      h(
        'button',
        { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': 'panel', 'aria-selected': ui.tab === id ? 'true' : 'false', tabindex: ui.tab === id ? '0' : '-1', onClick: () => go(id) },
        label,
        id === 'cart' && activeCount ? h('span', { class: 'count', text: activeCount }) : null,
        id === 'plan' && open ? h('span', { class: 'count', text: open }) : null
      )
    )
  );
}

function viewTab() {
  switch (ui.tab) {
    case 'plan':
      return viewPlan();
    case 'checkout':
      return viewCheckout();
    case 'activity':
      return viewActivity();
    case 'settings':
      return viewSettings();
    default:
      return viewCart();
  }
}

function viewOverlay() {
  const o = ui.overlay;
  switch (o.type) {
    case 'safety':
      return h('div', {}, safetyContent(), h('div', { class: 'actions' }, btn('Back', closeOverlay, { kind: 'primary' })));
    case 'need-icon':
      return viewNeedIcon();
    case 'allow-site':
      return viewAllowSite(o);
    case 'item-form':
      return viewItemForm(o);
    case 'ai-preview':
      return viewAiPreview(o);
    case 'fill-preview':
      return viewFillPreview(o);
    case 'fill-result':
      return viewFillResult(o);
    case 'order-form':
      return viewOrderForm(o);
    case 'forwarder-form':
      return viewForwarderForm(o);
    case 'export':
      return viewExport();
    case 'confirm':
      return viewConfirm(o);
    default:
      return h('p', { text: 'Unknown view.' });
  }
}

function closeOverlay() {
  ui.overlay = null;
  render();
}

// ---------- safety explanation ----------

function safetyContent() {
  return h(
    'div',
    {},
    h('h2', { text: 'What Hopcart does' }),
    h('p', { class: 'muted', text: 'Only when you press one of its buttons:' }),
    h(
      'ul',
      { class: 'plain' },
      statusLine('ok', 'Saves items you choose into one list across stores. You check the details before anything is saved.'),
      statusLine('ok', 'Asks planning questions: which address, whether to combine packages, how close you are to your duty-free limit.'),
      statusLine('ok', 'Fills boring checkout boxes (name, email, phone, address). You see every value first; only the boxes you tick get filled.')
    ),
    h('h2', { text: 'What Hopcart never does' }),
    h(
      'ul',
      { class: 'plain never' },
      [
        'Click buttons, tick boxes, press keys or submit forms',
        'Place orders or pay, with Google Pay, cards or anything else',
        'Read or type card numbers, passwords, security codes or discount codes',
        'Look inside embedded frames, where payment boxes usually are',
        'Open or change pages by itself',
        'Send your name, email, phone or addresses to an AI',
        "Track you or send data to its makers. There's no Hopcart server.",
      ].map((t) => h('li', { class: 'status' }, icon('no'), h('span', { text: t })))
    ),
    h('h2', { text: 'When a page reacts by itself' }),
    h('p', { text: "Some pages react on their own when a box changes, for example reloading when you pick a country, or saving what's been typed. Hopcart never sends a form itself. It types one box at a time, and if the page starts sending the form or leaving, Hopcart stops filling, blocks the browser's send when it can, and tells you. A page can also read and send what's in its boxes by itself, just as when you type. Lists that reload the page are left for you to choose." }),
    h('h2', { text: 'Sites' }),
    h('p', { text: "Hopcart can't see any site until you click its icon there or allow it. Your browser asks you for each store, and you can remove access anytime in Settings. Every fill is written to the Activity tab, before it starts." }),
    h('h2', { text: 'AI (optional)' }),
    h('p', { text: "Off by default. If you turn it on, it only suggests questions and, if you ask, looks up forwarder prices online. It can't click, type, open pages or change your addresses. You can see exactly what's sent before it's sent." })
  );
}

/**
 * What Hopcart saves and where it goes. Shown before setup, because the stores'
 * rules want people told inside the extension, and to agree, before it handles
 * their data. Keep it in step with docs/privacy.html.
 */
function dataContent() {
  return h(
    'div',
    {},
    h('h2', { text: 'What Hopcart saves' }),
    h('p', { class: 'muted', text: 'Only in this browser, on your computer:' }),
    h(
      'ul',
      { class: 'plain' },
      statusLine('info', 'Your name, email, phone and addresses, if you enter them. Used to fill the checkout boxes you tick.'),
      statusLine('info', 'Items you add, with their prices, links and stores, plus your planning answers and orders you mark as placed. Used for your list and plan.'),
      statusLine('info', 'A log of what Hopcart did and on which store, so you can check it.'),
      statusLine('info', 'An AI key, if you add one. Used only to contact that AI.')
    ),
    h('h2', { text: 'Where it goes' }),
    h(
      'ul',
      { class: 'plain' },
      statusLine('info', 'To a store: only the values you tick, typed into its checkout boxes.'),
      statusLine('info', 'To an online AI: only if you turn one on and press "Ask AI" or "Check live prices with AI". For questions, it gets your items, their stores and your planning details. For a forwarder price check, it gets the two countries, package and item counts, rough weight and total value. Never your name, contact details or addresses.'),
      statusLine('ok', "To Hopcart's makers: nothing.")
    ),
    h('p', { class: 'small', text: `You can see or delete all of it in Settings. Privacy policy: ${PRIVACY_URL}` })
  );
}

function viewOnboarding() {
  return h(
    'section',
    { class: 'onboard' },
    h('div', { class: 'brand' }, h('img', { src: 'icons/icon32.png', alt: '' }), 'Hopcart'),
    h('h1', { text: 'Before you start' }),
    h('p', { text: "Hopcart helps you buy from online stores that don't ship to your country, usually through a package forwarder. You stay in charge of every step." }),
    h('div', { class: 'card safe' }, safetyContent()),
    h('div', { class: 'card' }, dataContent()),
    pinTip(),
    h('div', { class: 'actions' }, btn('I agree. Set up my details', async () => {
      S.onboarded = true;
      ui.tab = 'settings';
      logActivity(S, 'setup', 'You read how Hopcart works and what it saves, agreed, and started setup.');
      await persist('onboarded', 'activity');
      render();
    }, { kind: 'primary' }))
  );
}

function viewNeedIcon() {
  return h(
    'div',
    {},
    h('h2', { text: "Hopcart can't see this tab yet" }),
    h('p', { text: "That's on purpose: Hopcart can't see any site until you let it." }),
    h('ol', {}, h('li', { text: 'Go to the store page you want.' }), h('li', { text: "Click the Hopcart icon in your browser's toolbar (or right-click the page and choose \"Add this item to Hopcart\")." }), h('li', { text: 'Press the button here again.' })),
    pinTip(),
    h('div', { class: 'actions' }, btn('OK', closeOverlay, { kind: 'primary' }))
  );
}

/** New extensions start hidden in the browser's Extensions menu. */
function pinTip() {
  return h('p', { class: 'hint', text: "Can't see the Hopcart icon? Click the Extensions button (the puzzle piece) in the toolbar, then the pin next to Hopcart." });
}

function viewAllowSite(o) {
  const host = hostOf(o.origin);
  return h(
    'div',
    {},
    h('h2', {}, 'Allow Hopcart on ', h('strong', { text: host }), '?'),
    h('p', { text: `Your browser will ask you to confirm. This lets Hopcart read product details and checkout boxes on ${host}, only when you press a Hopcart button.` }),
    h('ul', { class: 'plain' }, statusLine('ok', 'Only this store, nothing else'), statusLine('ok', 'Remove it anytime in Settings'), statusLine('ok', "Hopcart still never clicks, submits or pays here")),
    h('div', { class: 'actions' }, btn(`Allow on ${host}`, () => requestSite(o.origin, o.then ? { type: o.then, storeOrigin: o.storeOrigin } : null), { kind: 'primary' }), btn('Not now', closeOverlay))
  );
}

function viewConfirm(o) {
  return h(
    'div',
    {},
    h('h2', { text: o.title }),
    h('p', { text: o.text }),
    h('div', { class: 'actions' }, btn(o.yes || 'Yes', async () => { await o.onYes(); }, { kind: o.danger ? 'danger' : 'primary' }), btn('Cancel', closeOverlay))
  );
}

// ---------- Cart ----------

function safeUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || (TEST_MODE && x.protocol === 'http:') ? x.href : '';
  } catch {
    return '';
  }
}

function itemFromExtract(d) {
  const price = parsePrice(d?.price);
  const currency = isCurrencyCode(d?.currency) ? d.currency : currencyFromText(d?.priceText) || S.settings.dutyFreeCurrency || 'USD';
  return {
    id: uid('item'),
    origin: site.origin,
    storeName: clampStr(d?.storeName, 60) || hostOf(site.origin),
    title: clampStr(d?.title, 160),
    variant: clampStr(d?.variant, 80),
    price: price ?? '',
    currency,
    qty: 1,
    url: safeUrl(d?.url),
    platform: d?.platform === 'shopify' ? 'shopify' : '',
    available: d?.available !== false,
    status: 'active',
  };
}

async function startAddItem() {
  await refreshSite();
  renderSiteBar();
  if (!site.origin) {
    ui.overlay = { type: 'need-icon' };
    render();
    return;
  }
  ui.busy = 'add';
  render();
  try {
    const { result: data } = await runInTab(site.tabId, 'content/extract.js', PAGE.extract);
    ui.overlay = { type: 'item-form', mode: 'new', item: itemFromExtract(data || {}) };
  } catch (e) {
    if (!site.allowed) ui.overlay = { type: 'allow-site', origin: site.origin, then: 'add' };
    else toast(friendlyInjectError(e));
  } finally {
    ui.busy = '';
    render();
  }
}

function viewItemForm(o) {
  const it = o.item;
  const f = {
    title: inputRow({ label: 'Item', value: it.title, maxlength: 160 }),
    variant: inputRow({ label: 'Size / colour / options', value: it.variant, maxlength: 80, placeholder: 'e.g. Size: M' }),
    price: inputRow({ label: 'Price (each)', value: it.price === '' ? '' : String(it.price), placeholder: '0.00', maxlength: 20 }),
    currency: selectRow({ label: 'Currency', value: it.currency, options: [...new Set([it.currency, ...CURRENCIES].filter(Boolean))].map((c) => ({ value: c, text: c })) }),
    qty: inputRow({ label: 'Quantity', value: String(it.qty || 1), type: 'number', min: 1, max: 99, step: 1 }),
  };
  const save = () => {
    const title = clampStr(f.title.input.value, 160);
    const price = parsePrice(f.price.input.value);
    const qty = Math.max(1, Math.min(99, parseInt(f.qty.input.value, 10) || 1));
    if (!title) return toast('Add a name for the item.');
    if (price == null) return toast('Enter the price as a number, like 33.00');
    const updated = { ...it, title, variant: clampStr(f.variant.input.value, 80), price, currency: f.currency.input.value, qty };
    if (o.mode === 'new') {
      S.cart.push({ ...updated, addedAt: Date.now() });
      logActivity(S, 'cart', `Added "${title}" from ${hostOf(it.origin)} to your list.`, it.origin);
    } else {
      const i = S.cart.findIndex((x) => x.id === it.id);
      if (i > -1) S.cart[i] = updated;
      logActivity(S, 'cart', `Edited "${title}".`, it.origin);
    }
    persist('cart', 'activity');
    ui.overlay = null;
    ui.tab = 'cart';
    render();
  };
  return h(
    'div',
    {},
    h('h2', { text: o.mode === 'new' ? 'Check this item' : 'Edit item' }),
    o.mode === 'new' ? h('p', { class: 'muted small', text: 'Hopcart read these details from the page. Pages can be wrong, so please check them.' }) : null,
    h('p', { class: 'small' }, 'Store: ', h('strong', { text: hostOf(it.origin) })),
    it.available === false ? h('div', { class: 'card warn small', text: 'The page says this may be sold out.' }) : null,
    f.title.row,
    f.variant.row,
    h('div', { class: 'grid2' }, f.price.row, f.currency.row),
    f.qty.row,
    it.url ? h('p', { class: 'small muted', text: `Link: ${clampStr(it.url, 90)}` }) : null,
    o.mode === 'new' && !site.allowed && site.origin === it.origin
      ? h('div', { class: 'card soft small' }, h('p', { text: `Tip: allow Hopcart on ${hostOf(it.origin)} so it can help at checkout without clicking its icon each time.` }), btn(`Allow on ${hostOf(it.origin)}`, () => requestSite(it.origin, null), { small: true }))
      : null,
    h('div', { class: 'actions' }, btn(o.mode === 'new' ? 'Save to my list' : 'Save', save, { kind: 'primary' }), btn('Cancel', closeOverlay))
  );
}

function removeItem(item) {
  S.cart = S.cart.filter((x) => x.id !== item.id);
  logActivity(S, 'cart', `Removed "${item.title}" from your list.`, item.origin);
  persist('cart', 'activity');
  render();
}

function storeCartUrl(s) {
  return s.platform === 'shopify' ? `${s.origin}/cart` : s.origin;
}

function viewCart() {
  const stores = storesInCart(S.cart);
  const ordered = S.cart.filter((i) => i.status === 'ordered');
  const currencies = new Set(stores.map((s) => (s.mixedCurrency ? '*' : s.currency)));
  return h(
    'section',
    { class: 'view' },
    h('h2', { class: 'sr-only', text: 'Your list' }),
    h('div', { class: 'actions' }, btn(ui.busy === 'add' ? 'Reading the page…' : '+ Add item from this page', startAddItem, { kind: 'primary', disabled: ui.busy === 'add' })),
    h('p', { class: 'hint', text: "Choose the size or colour on the store page first. You'll check every detail before it's saved." }),
    !stores.length
      ? h('div', { class: 'card soft' }, h('p', {}, h('strong', { text: 'Your list is empty' })), h('p', { class: 'small', text: 'Open a product page on any store, then press "Add item from this page". Items from different stores are kept together here.' }))
      : stores.map((s) =>
          h(
            'div',
            { class: 'card' },
            h('div', { class: 'card-head' }, h('h3', { text: s.name }), btn('Open store', () => openUrl(storeCartUrl(s)), { kind: 'link', small: true })),
            s.items.map((i) =>
              h(
                'div',
                { class: 'item' },
                h('div', {}, h('div', { class: 't', text: i.title }), i.variant ? h('div', { class: 'v', text: i.variant }) : null, h('div', { class: 'v', text: `${formatMoney(i.price, i.currency)} × ${i.qty}` })),
                h(
                  'div',
                  { class: 'actions end', style: 'margin-top:0' },
                  i.url ? btn('Open', () => openUrl(i.url), { small: true, kind: 'link' }) : null,
                  btn('Edit', () => { ui.overlay = { type: 'item-form', mode: 'edit', item: { ...i } }; render(); }, { small: true }),
                  btn('Remove', () => removeItem(i), { small: true, kind: 'danger' })
                )
              )
            ),
            h('div', { class: 'total' }, h('span', { text: 'Items' }), h('span', { text: s.mixedCurrency ? 'mixed currencies' : formatMoney(s.subtotal, s.currency) }))
          )
        ),
    stores.length > 1 && currencies.size === 1 && !currencies.has('*')
      ? h('div', { class: 'total' }, h('span', { text: 'All stores' }), h('span', { text: formatMoney(round2(stores.reduce((n, s) => n + s.subtotal, 0)), stores[0].currency) }))
      : null,
    stores.length ? h('p', { class: 'hint', text: "Totals are items only. Shipping, forwarder fees and taxes come later." }) : null,
    ordered.length
      ? h('details', { class: 'card soft' }, h('summary', { text: `Already ordered (${ordered.length})` }), ordered.map((i) => h('div', { class: 'item' }, h('div', {}, h('div', { class: 't', text: i.title }), h('div', { class: 'v', text: hostOf(i.origin) })), h('div', { class: 'p', text: formatMoney(i.price * i.qty, i.currency) }))))
      : null
  );
}

// ---------- Plan ----------

function selectedOptionId(q) {
  if (q.id.startsWith('ship:')) return S.plan.shipTo[q.store] || (['unsure', 'need'].includes(S.plan.answers[q.id]?.optionId) ? S.plan.answers[q.id].optionId : '');
  if (q.id.startsWith('billing:')) return S.plan.billing[q.store] || '';
  if (q.id === 'combine') return S.plan.combine || '';
  return S.plan.answers[q.id]?.optionId || '';
}

function isAnswered(q) {
  const sel = selectedOptionId(q);
  return !!sel && sel !== 'need'; // "I need a forwarder" is only done once you've picked one
}

function answer(q, optionId) {
  const opt = q.options.find((o) => o.id === optionId);
  const doIt = () => {
    if (applyAnswer(S, q, optionId)) {
      persist('plan');
      ui.overlay = null;
      render();
    }
  };
  // An AI suggestion may only change the plan after you confirm the change,
  // described here by Hopcart, not by the AI.
  if (q.source === 'ai' && opt?.effect && effectText(S, opt.effect)) {
    ui.overlay = { type: 'confirm', title: 'Change your plan?', text: `${effectText(S, opt.effect)}. This came from an AI suggestion, so make sure it's what you want.`, yes: 'Yes, change it', onYes: async () => doIt() };
    render();
    return;
  }
  doIt();
}

function viewPlan() {
  const stores = storesInCart(S.cart);
  if (!stores.length) {
    return h('section', { class: 'view' }, h('p', { class: 'muted', text: 'Add items first. Then Hopcart asks a few questions to plan shipping and customs.' }));
  }
  const notes = buildNotes(S);
  const qs = allQuestions(S);
  const answered = qs.filter(isAnswered).length;
  return h(
    'section',
    { class: 'view' },
    h('h2', { text: 'Your plan' }),
    h(
      'ul',
      { class: 'plain' },
      stores.map((s) => {
        const d = destinationFor(S, s.origin);
        return statusLine(d ? 'ok' : 'warn', `${s.name}: ${d ? `ships to ${d.label}` : 'destination not chosen yet'}`);
      }),
      notes.map((n) => statusLine(n.level, n.text))
    ),
    h('h3', { text: `Questions (${answered} of ${qs.length} answered)` }),
    qs.map((q) => {
      const sel = selectedOptionId(q);
      return h(
        'div',
        { class: 'card q' },
        h('div', { class: `tag${q.source === 'ai' ? ' ai' : ''}`, text: q.source === 'ai' ? 'AI suggestion · double-check facts' : 'Planning question' }),
        h('p', {}, h('strong', { text: q.text })),
        q.why ? h('p', { class: 'why', text: q.why }) : null,
        h(
          'div',
          { class: 'opts' },
          q.options.map((o) => {
            const change = q.source === 'ai' ? effectText(S, o.effect) : '';
            return h('button', { type: 'button', class: 'btn opt', 'aria-pressed': sel === o.id ? 'true' : 'false', onClick: () => answer(q, o.id) }, o.label, change ? h('span', { class: 'effect', text: change }) : null);
          })
        ),
        q.source === 'rules' && sel === 'need' ? viewPicker(q) : null
      );
    }),
    viewAiBox()
  );
}

// ---------- Choosing a forwarder (inside the shipping question) ----------

function pickerState(origin) {
  return (S.plan.picker[origin] ||= {});
}

function setPicker(origin, patch) {
  Object.assign(pickerState(origin), patch);
  persist('plan');
  render();
}

function viewPicker(q) {
  const origin = q.store;
  const p = pickerState(origin);
  const ctx = pickerContext(S, origin);
  if (p.choice) return viewPickedForwarder(q, p, ctx);

  const from = selectRow({ label: 'Store ships from', value: ctx.from, options: countryOptions() });
  from.input.addEventListener('change', () => setPicker(origin, { from: from.input.value, live: null }));
  const to = selectRow({ label: 'To', value: ctx.to, options: countryOptions() });
  to.input.addEventListener('change', async () => {
    S.settings.country = to.input.value;
    for (const x of Object.values(S.plan.picker)) x.live = null;
    await persist('settings', 'plan');
    render();
  });
  const kg = selectRow({ label: 'Rough weight, all together', value: String(ctx.kg), options: WEIGHTS.map((w) => ({ value: String(w), text: `Up to ${w} kg` })), hint: `Hopcart's guess for ${ctx.items} item${ctx.items === 1 ? '' : 's'}. Change it if you know better.` });
  kg.input.addEventListener('change', () => setPicker(origin, { kg: Number(kg.input.value), live: null }));

  const route = routeFacts(FACTS, ctx.from, ctx.to);
  const { rows, reason, withShipping } = compareForwarders(route, ctx);
  const routeName = `${countryName(ctx.from) || 'this country'} to ${countryName(ctx.to) || 'yours'}`;
  return h(
    'div',
    { class: 'picker' },
    h('h4', { text: 'Pick a package forwarder' }),
    h('p', { class: 'small muted', text: "It gives you an address in the store's country, receives your package there and ships it on to you." }),
    grid2(from.row, to.row),
    kg.row,
    rows.length
      ? [
          rows.map((row, i) => viewForwarderOption(origin, row, i === 0 ? reason : '', ctx)),
          withShipping ? null : h('p', { class: 'hint', text: `Compared on fees, storage and combining, because not all of them publish a shipping price${countryName(ctx.to) ? ` to ${countryName(ctx.to)}` : ''}. Each site's calculator shows its own.` }),
          h('p', { class: 'hint', text: `Checked on ${formatDate(route.checkedOn)}. Prices change, so confirm on the forwarder's site. Customs and VAT are extra. Nobody pays to be listed here.` }),
        ]
      : h('p', { class: 'small', text: ctx.from && ctx.to ? `Hopcart has no built-in comparison for ${routeName} yet.` : 'Choose both countries to compare.' }),
    viewLivePrices(origin, p, ctx, route),
    h('div', { class: 'actions' }, btn('I already have one, or want another', () => setPicker(origin, { choice: { name: '', site: '' } }), { small: true }))
  );
}

function factLine(label, text) {
  return h('div', { class: 'fact' }, h('dt', { text: label }), h('dd', { text: text || 'not published' }));
}

function sourceLines(list, gaps = []) {
  return h(
    'details',
    { class: 'small' },
    h('summary', { text: gaps.length ? 'Sources, and what we couldn\'t confirm' : 'Sources' }),
    h('ul', {}, list.map((s) => h('li', { class: 'addr', text: s }))),
    gaps.length ? [h('p', { text: 'Not confirmed:' }), h('ul', {}, gaps.map((g) => h('li', { text: g })))] : null
  );
}

function viewForwarderOption(origin, { f, plan, fees, rate }, reason, ctx) {
  const several = ctx.packages > 1;
  const combining = { true: `yes, ${feeText(plan.combineFee)}`, false: 'no' }[plan.combines] || '';
  const cost = fees.amount == null ? '' : `${fees.atMost ? 'up to ' : ''}${formatMoney(fees.amount, fees.currency)} fees`;
  const shipping = rate ? `${formatMoney(rate.amount, rate.currency)} up to ${rate.maxKg} kg with ${rate.service}${rate.days ? `, ${rate.days} days` : ''}` : f.rates.length ? 'price not published for this weight' : 'price not published, use its calculator';
  return h(
    'div',
    { class: `fwd${reason ? ' best' : ''}` },
    reason ? h('div', { class: 'tag', text: 'Best fit for this cart' }) : null,
    h('div', { class: 'card-head' }, h('h5', { text: f.name }), h('strong', { class: 'small', text: `${cost}${fees.missing.length ? ' + unknown' : ''}` })),
    reason ? h('p', { class: 'small', text: reason }) : null,
    h(
      'dl',
      { class: 'facts' },
      factLine('Plan', `${plan.name}${plan.monthlyFee?.amount ? `, ${formatMoney(plan.monthlyFee.amount, plan.monthlyFee.currency)} a month` : ''}`),
      factLine('Package fee', feeText(plan.perPackageFee)),
      several ? factLine('Combining', combining) : null,
      factLine('Free storage', plan.freeStorageDays == null ? '' : `${plan.freeStorageDays} days`),
      factLine('Shipping', shipping),
      factLine('Address in', f.addressIn)
    ),
    h('details', { class: 'small' }, h('summary', { text: 'Limits and notes' }), [f.limits, plan.storageNote && `Storage: ${plan.storageNote}`, f.rateNote].filter(Boolean).map((t) => h('p', { text: t }))),
    sourceLines(f.sources.map((s) => `${s.what}: ${s.url}`), f.unconfirmed),
    h('div', { class: 'actions' }, btn(`Choose ${f.name}`, () => setPicker(origin, { choice: { name: f.name, site: f.site } }), { kind: reason ? 'primary' : 'secondary', small: true }))
  );
}

function viewLivePrices(origin, p, ctx, route) {
  const ai = S.settings.ai;
  // Only the official pages behind the built-in list.
  const pages = [...new Set((route?.forwarders || []).flatMap((f) => f.sources.map((s) => s.url)))].slice(0, 20);
  const status = liveStatus(ai, pages);
  const busy = ui.busy === `live:${origin}`;
  const note = {
    ok: ai.provider === 'gemini' ? "Gemini reads the official pages listed above, using your key. Sends the two countries, package and item counts, rough weight and total value. Never an address." : "Claude searches the web, using your key. Usually costs a few cents. Sends the two countries, package and item counts, rough weight and total value. Never an address.",
    off: 'Needs your own Gemini or Claude key.',
    key: 'Add your API key in Settings first.',
    offline: "The built-in browser AI can't look things up online. This needs your own Gemini or Claude key.",
    'no-pages': "Gemini can only re-check forwarders Hopcart already lists, and there are none for this route yet. A Claude key can search the web for any route.",
  }[status];
  return h(
    'div',
    { class: 'live' },
    p.live ? viewLiveResults(origin, p.live) : null,
    h(
      'div',
      { class: 'actions' },
      status === 'ok'
        ? btn(busy ? 'Checking prices…' : p.live ? 'Check again with AI' : 'Check live prices with AI', () => onCheckLive(origin, ctx, pages), { disabled: !!ui.busy || !ctx.from || !ctx.to })
        : btn('Set up AI to check live prices', () => { ui.tab = 'settings'; render(); })
    ),
    h('p', { class: 'hint', text: note })
  );
}

function viewLiveResults(origin, live) {
  return h(
    'div',
    {},
    h('div', { class: 'tag ai', text: `Found by AI ${timeAgo(live.at)} · double-check on the site` }),
    live.items.length
      ? live.items.map((f) =>
          h(
            'div',
            { class: 'fwd' },
            h('h5', { text: f.name }),
            h('dl', { class: 'facts' }, factLine('Shipping', f.shipping || 'not found'), factLine('Fees', f.fees || 'not found'), factLine('Free storage', f.storage || 'not found'), factLine('Combines packages', f.combining || 'not found')),
            sourceLines(f.sources),
            h('div', { class: 'actions' }, btn(`Choose ${f.name}`, () => setPicker(origin, { choice: { name: f.name, site: f.site || f.sources[0] } }), { small: true }))
          )
        )
      : h('p', { class: 'small', text: "The AI didn't find a forwarder it could back up with a page." })
  );
}

function onCheckLive(origin, ctx, pages) {
  const ai = S.settings.ai;
  const request = buildLiveRequest(ctx, { provider: ai.provider, pages });
  const send = () => sendLiveCheck(origin, request);
  if (ai.confirmEachSend) {
    ui.overlay = { type: 'ai-preview', request, dataTitle: 'Your shipment', extra: ai.provider === 'gemini' ? 'Gemini may open the pages listed below.' : 'Claude may search the web to answer.', onSend: send };
    render();
    return;
  }
  send();
}

/** Called straight from a click, so the browser can show its permission prompt. */
function sendLiveCheck(origin, request) {
  const ai = S.settings.ai;
  withAiAccess(PROVIDERS[ai.provider].host, async () => {
    ui.busy = `live:${origin}`;
    render();
    try {
      const { forwarders, model } = await askLivePrices(ai, request);
      // Looked up by origin again: the panel may have reloaded its data meanwhile.
      pickerState(origin).live = { at: Date.now(), items: forwarders };
      logActivity(S, 'ai', `Asked ${PROVIDERS[ai.provider].label} (${model}) to check live forwarder prices. Got ${forwarders.length} forwarder${forwarders.length === 1 ? '' : 's'}. No personal details were sent.`, origin);
      await persist('plan', 'activity');
    } catch (e) {
      toast(e?.message || String(e));
    } finally {
      ui.busy = '';
      render();
    }
  });
}

/** Step 2: sign up on its site, then paste the address it gives you. */
function viewPickedForwarder(q, p, ctx) {
  const origin = q.store;
  const { name, site: address } = p.choice;
  const prefix = `pick.${origin}.`;
  const label = keepDraft(`${prefix}label`, inputRow({ label: "Forwarder's name", value: name, placeholder: 'e.g. the company that gave you the address', maxlength: 40, hint: "The company's name, not yours." }));
  const addr = addressInputs({ line1: '', line2: '', city: '', region: '', postal: '', country: ctx.from }, 'Your suite / unit number goes here. Without it the forwarder can\'t match the package to you.', prefix);
  return h(
    'div',
    { class: 'picker' },
    h('h4', { text: name ? `Use ${name}` : 'Use your own forwarder' }),
    address
      ? [
          h('p', { class: 'small' }, h('strong', { text: '1. Sign up on its site. ' }), 'Hopcart has no links out, so copy this address into a new tab:'),
          h('div', { class: 'copyrow' }, h('span', { class: 'addr', text: address }), btn('Copy', () => copyText(address), { small: true, title: `Copy ${address}` })),
          h('p', { class: 'small' }, h('strong', { text: '2. Paste the address it gives you, ' }), 'including your suite number.'),
        ]
      : h('p', { class: 'small', text: 'Paste the address it gave you, including your suite number.' }),
    label.row,
    addr.rows,
    h('p', { class: 'hint', text: 'Saved on this computer only. Never sent to an AI.' }),
    h(
      'div',
      { class: 'actions' },
      btn('Save and use for this store', async () => {
        const f = saveForwarder('', clampStr(label.input.value, 40), addr.read());
        if (!f) return;
        dropDrafts(prefix);
        delete S.plan.picker[origin];
        // The question now has this forwarder as an answer: choose it.
        const now = allQuestions(S).find((x) => x.id === q.id);
        if (now) applyAnswer(S, now, `fwd:${f.id}`);
        await persist('forwarders', 'plan', 'activity');
        render();
        toast(`Saved. ${hostOf(origin)} now ships to ${f.label}.`);
      }, { kind: 'primary' }),
      btn('Back to the list', () => { dropDrafts(prefix); setPicker(origin, { choice: null }); })
    )
  );
}

/** Add or change a forwarder in memory. Returns it, or null (with a message) if something's missing. */
function saveForwarder(id, name, a) {
  if (!name || !a.line1 || !a.city || !a.country) {
    toast('Fill in at least the name, address line 1, city and country.');
    return null;
  }
  let f = S.forwarders.find((x) => x.id === id);
  if (f) Object.assign(f, a, { label: name });
  else {
    f = { id: uid('fwd'), label: name, ...a };
    S.forwarders.push(f);
  }
  logActivity(S, 'settings', `You saved the forwarder "${name}".`);
  return f;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied.');
  } catch {
    toast('Select the text and copy it.');
  }
}

function viewAiBox() {
  const p = S.settings.ai.provider;
  if (p === 'none') {
    return h(
      'div',
      { class: 'card soft' },
      h('p', {}, h('strong', { text: 'Want smarter questions?' })),
      h('p', { class: 'small muted', text: "Turn on an AI in Settings. There are free options (your browser's built-in AI, or a free Gemini key). It only suggests questions and, with your own key, checks live forwarder prices. It can't do anything on store pages." }),
      btn('Open AI settings', () => { ui.tab = 'settings'; render(); }, { small: true })
    );
  }
  const pct = ui.aiProgress;
  return h(
    'div',
    { class: 'card soft' },
    h('p', {}, h('strong', { text: `AI: ${PROVIDERS[p]?.label || p}` })),
    h('p', { class: 'small muted', text: p === 'builtin' ? 'Runs on this computer. Nothing leaves your device.' : "Sends item names, sizes and prices, the stores' web addresses, your destination country, duty-free limit, target date, customs note, forwarder names and countries, and your planning choices. Never your name, contact details or any address." }),
    h(
      'div',
      { class: 'actions' },
      btn(ui.busy === 'ai' ? 'Thinking…' : 'Ask AI for more questions', onAskAI, { kind: 'primary', disabled: ui.busy === 'ai' }),
      S.plan.aiQuestions.length ? btn('Clear AI questions', clearAiQuestions, { small: true }) : null
    ),
    ui.busy === 'ai' && pct != null ? h('p', { class: 'small muted' }, h('span', { class: 'spinner' }), `Downloading the on-device model: ${Math.round(pct * 100)}%`) : null
  );
}

function clearAiQuestions() {
  const ids = S.plan.aiQuestions.map((q) => q.id);
  S.plan.aiQuestions = [];
  const undone = undoAnswers(S, ids);
  persist('plan');
  render();
  toast(undone ? `Removed the AI questions and put back your earlier choice${undone === 1 ? '' : 's'} (${undone}).` : 'Removed the AI questions.');
}

function onAskAI() {
  const ai = S.settings.ai;
  if (ai.provider !== 'builtin' && ai.confirmEachSend) {
    ui.overlay = { type: 'ai-preview', request: buildRequest(S) };
    render();
    return;
  }
  sendToAI();
}

function viewAiPreview(o) {
  const p = S.settings.ai.provider;
  return h(
    'div',
    {},
    h('h2', { text: `Send this to ${PROVIDERS[p]?.label || 'the AI'}?` }),
    h('p', { class: 'small', text: 'This is the exact text that will be sent, along with your API key. No names, emails, phone numbers or addresses.' }),
    h('h3', { text: 'Instructions for the AI' }),
    h('pre', { class: 'data', tabindex: '0', role: 'region', 'aria-label': 'Instructions for the AI', text: o.request.system }),
    o.extra ? h('p', { class: 'small', text: o.extra }) : null,
    h('h3', { text: o.dataTitle || 'Your shopping data' }),
    h('pre', { class: 'data', tabindex: '0', role: 'region', 'aria-label': 'Data to send', text: o.request.user }),
    h('div', { class: 'actions' }, btn('Send', () => { ui.overlay = null; if (o.onSend) o.onSend(); else sendToAI(o.request); }, { kind: 'primary' }), btn('Cancel', closeOverlay)),
    h('p', { class: 'hint', text: 'You can turn off this check in Settings → AI.' })
  );
}

/** Called straight from a click, so the browser can show its permission prompt. */
function sendToAI(request = null) {
  const ai = S.settings.ai;
  const host = PROVIDERS[ai.provider]?.host;
  const go = async () => {
    ui.busy = 'ai';
    ui.aiProgress = null;
    render();
    try {
      const n = storesInCart(S.cart).reduce((k, s) => k + s.items.length, 0);
      const { questions, model } = await askAI(S, {
        request, // exactly what you saw in the preview, if there was one
        onProgress: (p) => {
          ui.aiProgress = p;
          render();
        },
      });
      const existing = new Set(S.plan.aiQuestions.map((q) => q.id));
      for (const q of questions) if (!existing.has(q.id)) S.plan.aiQuestions.push(q);
      S.plan.aiAt = Date.now();
      logActivity(S, 'ai', `Asked ${PROVIDERS[ai.provider].label}${model ? ` (${model})` : ''} for planning questions about ${n} item${n === 1 ? '' : 's'}. Got ${questions.length} question${questions.length === 1 ? '' : 's'}. No personal details were sent.`);
      await persist('plan', 'activity');
      toast(questions.length ? `The AI suggested ${questions.length} question${questions.length === 1 ? '' : 's'}.` : 'The AI had no new questions.');
    } catch (e) {
      toast(e?.message || String(e));
    } finally {
      ui.busy = '';
      ui.aiProgress = null;
      render();
    }
  };
  if (host) withAiAccess(host, go);
  else go();
}

/** Must run straight from a click, so the browser can show its permission prompt. */
function withAiAccess(host, go) {
  chrome.permissions.request({ origins: [host] }).then(
    (ok) => (ok ? go() : toast('Hopcart needs your OK to contact the AI service.')),
    () => toast("Your browser didn't allow that request.")
  );
}

// ---------- Checkout ----------

function viewCheckout() {
  const stores = storesInCart(S.cart);
  return h(
    'section',
    { class: 'view' },
    h('h2', { class: 'sr-only', text: 'Checkout' }),
    h(
      'div',
      { class: 'card safe' },
      h('p', {}, h('strong', { text: 'How checkout works with Hopcart' })),
      h(
        'ol',
        { class: 'small' },
        h('li', { text: "Open the store and go to its checkout page." }),
        h('li', { text: 'Press "Fill details on this page". Hopcart shows every value first, and only the boxes you tick get filled.' }),
        h('li', { text: 'You check the page, choose shipping, and pay with Google Pay or your card. Hopcart never presses Pay or Place order.' })
      )
    ),
    stores.length ? stores.map(viewCheckoutCard) : h('p', { class: 'muted', text: 'Nothing to check out yet.' }),
    S.orders.length ? viewOrders() : null
  );
}

function viewCheckoutCard(s) {
  const dest = destinationFor(S, s.origin);
  const options = [
    { value: '', text: 'Choose…' },
    { value: 'home', text: `My home${S.home.country ? ` (${countryName(S.home.country)})` : ''}` },
    ...S.forwarders.map((f) => ({ value: `fwd:${f.id}`, text: forwarderShortLabel(f) })),
  ];
  const sel = selectRow({ label: 'Ship this order to', value: S.plan.shipTo[s.origin] || '', options });
  sel.input.addEventListener('change', () => {
    if (sel.input.value) S.plan.shipTo[s.origin] = sel.input.value;
    else delete S.plan.shipTo[s.origin];
    persist('plan');
    render();
  });
  const busy = ui.busy === `fill:${s.origin}`;
  return h(
    'div',
    { class: 'card' },
    h('div', { class: 'card-head' }, h('h3', { text: s.name }), h('span', { class: 'small muted', text: s.mixedCurrency ? '' : formatMoney(s.subtotal, s.currency) })),
    sel.row,
    h('ul', { class: 'plain small' }, checklistFor(S, s.origin).map((c) => statusLine(c.level, c.text))),
    h(
      'div',
      { class: 'actions' },
      btn('Open store', () => openUrl(storeCartUrl(s))),
      btn(busy ? 'Reading the page…' : 'Fill details on this page', () => startFill(s.origin), { kind: 'primary', disabled: !dest || !!ui.busy }),
      btn('I placed this order', () => { ui.overlay = { type: 'order-form', origin: s.origin }; render(); })
    )
  );
}

function fillContext(storeOrigin) {
  return { profile: S.profile, destination: destinationFor(S, storeOrigin), billing: billingFor(S, storeOrigin) };
}

const PREVIEW_MAX_AGE = 10 * 60 * 1000;

function previewOverlay(storeOrigin, scan, documentId, tabId, pageUrl, notice = '') {
  const rows = proposeFills(scan, fillContext(storeOrigin));
  return {
    type: 'fill-preview',
    storeOrigin,
    scan,
    rows,
    checked: new Set(rows.filter((r) => r.checked).map((r) => r.i)),
    tabId,
    pageUrl,
    documentId,
    scannedAt: Date.now(),
    crossStoreOk: false,
    notice,
  };
}

async function startFill(storeOrigin) {
  if (!destinationFor(S, storeOrigin)) {
    toast('Choose where this order ships first.');
    return;
  }
  await refreshSite();
  renderSiteBar();
  if (!site.origin) {
    ui.overlay = { type: 'need-icon' };
    render();
    return;
  }
  ui.busy = `fill:${storeOrigin}`;
  render();
  try {
    const { result: scan, documentId } = await runInTab(site.tabId, 'content/formfill.js', PAGE.scan);
    if (!scan) throw new Error('No answer from the page');
    ui.overlay = previewOverlay(storeOrigin, scan, documentId, site.tabId, site.url);
  } catch (e) {
    if (!site.allowed) ui.overlay = { type: 'allow-site', origin: site.origin, then: 'fill', storeOrigin };
    else toast(friendlyInjectError(e));
  } finally {
    ui.busy = '';
    render();
  }
}

const OTHER_STATUS_TEXT = {
  same: (r) => `Already "${clampStr(r.display, 60)}"`,
  left: () => 'Left for you',
  nomatch: (r) => `No matching choice for "${r.display}"`,
  hidden: () => 'Not visible on the page',
  reloads: () => 'Changing it reloads the page',
  switcher: () => "The site's own picker",
  empty: () => 'Nothing to fill',
};

function viewFillPreview(o) {
  const dest = destinationFor(S, o.storeOrigin);
  const pageHost = hostOf(originOf(o.pageUrl) || '');
  const storeHost = hostOf(o.storeOrigin);
  const crossStore = pageHost && pageHost !== storeHost;
  const fillable = o.rows.filter((r) => r.status === 'new' || r.status === 'replace');
  const other = o.rows.filter((r) => !(r.status === 'new' || r.status === 'replace'));
  const n = fillable.filter((r) => o.checked.has(r.i)).length;
  const sections = ['unknown', 'shipping', 'billing'].filter((sec) => fillable.some((r) => r.section === sec));
  const onlyBilling = dest?.kind === 'forwarder' && o.rows.some((r) => r.section === 'billing') && !o.rows.some((r) => r.section === 'shipping' && ['line1', 'city', 'postal'].includes(r.kind));

  const rowView = (r) => {
    const cb = h('input', {
      type: 'checkbox',
      checked: o.checked.has(r.i),
      'aria-label': `Fill ${r.label}`,
      onChange: (e) => {
        if (e.target.checked) o.checked.add(r.i);
        else o.checked.delete(r.i);
        render();
      },
    });
    return h(
      'div',
      { class: 'fillrow' },
      cb,
      h('div', {}, h('div', { class: 'lbl', text: r.label }), h('div', { class: 'val', text: r.display }), r.status === 'replace' ? h('div', { class: 'was', text: `Replaces what's there now: "${clampStr(r.current, 60)}"` }) : null, r.note ? h('div', { class: 'note', text: r.note }) : null)
    );
  };
  const otherView = (r) =>
    h(
      'div',
      { class: 'fillrow off' },
      h('span', {}),
      h('div', {}, h('div', { class: 'lbl', text: r.label }), h('div', { class: 'val', text: (OTHER_STATUS_TEXT[r.status] || OTHER_STATUS_TEXT.empty)(r) }), r.note ? h('div', { class: 'note', text: r.note }) : null)
    );

  const crossBox = h('input', {
    type: 'checkbox',
    checked: o.crossStoreOk,
    id: 'cross-ok',
    onChange: (e) => {
      o.crossStoreOk = e.target.checked;
      render();
    },
  });

  return h(
    'div',
    {},
    h('h2', {}, 'Check what Hopcart will type on ', h('strong', { text: pageHost })),
    o.notice ? h('div', { class: 'card warn small', text: o.notice }) : null,
    crossStore
      ? h(
          'div',
          { class: 'card warn small' },
          h('p', {}, h('strong', { text: `This page is ${pageHost}, but these are the details for your ${storeHost} order.` })),
          h('label', { class: 'check', for: 'cross-ok' }, crossBox, h('span', { text: `Yes, this checkout is for my ${storeHost} order` }))
        )
      : null,
    dest ? h('p', { class: 'small' }, 'Shipping to ', h('strong', { text: dest.label }), `: ${addressLine(dest.address)}`) : null,
    !o.rows.length ? h('div', { class: 'card warn', text: "Hopcart didn't find contact or address boxes on this page. Go to the store's checkout page and try again." }) : null,
    o.rows.length && !fillable.length && o.rows.some((r) => r.status === 'hidden')
      ? h('div', { class: 'card warn small', text: "Hopcart found boxes, but they're hidden right now. If a pop-up or cookie banner is over the page, close it, then press Fill details again." })
      : null,
    onlyBilling ? h('div', { class: 'card warn small', text: 'This page only shows billing boxes. If the store has a "Ship to a different address" option, tick it yourself first, then press Fill again so Hopcart can add the forwarder address.' }) : null,
    sections.map((sec) => h('div', { class: 'card' }, h('h3', { text: SECTION_LABELS[sec] }), fillable.filter((r) => r.section === sec).map(rowView))),
    other.length ? h('details', { class: 'card soft' }, h('summary', { text: `Not filled (${other.length})` }), other.map(otherView)) : null,
    o.scan.blocked.length || o.scan.frames
      ? h(
          'div',
          { class: 'card safe small' },
          h('p', {}, h('strong', { text: 'Hopcart will not touch:' })),
          o.scan.blocked.length ? h('p', { text: o.scan.blocked.map((b) => b.label).join(', ') }) : null,
          o.scan.frames ? h('p', { text: `${o.scan.frames} embedded frame${o.scan.frames === 1 ? '' : 's'} on this page (payment boxes usually live there). Hopcart can't see inside them and doesn't try.` }) : null
        )
      : null,
    h(
      'div',
      { class: 'actions' },
      btn(ui.busy === 'filling' ? 'Filling…' : `Fill ${n} ticked box${n === 1 ? '' : 'es'}`, confirmFill, { kind: 'primary', disabled: !n || ui.busy === 'filling' || (crossStore && !o.crossStoreOk) }),
      btn('Cancel', closeOverlay)
    ),
    h('p', { class: 'hint', text: "Hopcart only types into the ticked boxes. It won't click Continue, Pay or Place order." })
  );
}

function samePage(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname;
  } catch {
    return false;
  }
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : word.endsWith('x') ? 'es' : 's'}`;
}

async function confirmFill() {
  const o = ui.overlay;
  const fills = fillsFromRows(o.rows, o.checked);
  if (!fills.length) return;
  ui.busy = 'filling';
  render();
  let entry = null;
  try {
    const tab = await chrome.tabs.get(o.tabId).catch(() => null);
    if (!tab?.url || !samePage(tab.url, o.pageUrl)) {
      ui.overlay = null;
      toast('The page changed since Hopcart looked at it, so nothing was filled. Press "Fill details" again.');
      return;
    }
    // Read the same page again, right now, and make sure every ticked box is
    // still there and unchanged. Otherwise show the new boxes to check.
    let fresh;
    try {
      ({ result: fresh } = await runInTab(o.tabId, 'content/formfill.js', PAGE.scan, [], o.documentId));
    } catch {
      fresh = null;
    }
    if (!fresh) {
      ui.overlay = null;
      toast('The page reloaded since Hopcart looked at it, so nothing was filled. Press "Fill details" again.');
      return;
    }
    const freshRows = proposeFills(fresh, fillContext(o.storeOrigin));
    if (Date.now() - o.scannedAt > PREVIEW_MAX_AGE || !approvedStillMatch(o.rows, o.checked, freshRows)) {
      ui.overlay = previewOverlay(o.storeOrigin, fresh, o.documentId, o.tabId, tab.url, 'The page changed since you checked it (or the check is old), so nothing was filled. Please check these boxes again.');
      return;
    }

    const origin = originOf(tab.url);
    const host = hostOf(origin);
    const kindsOf = (list) => [...new Set(list.map((x) => KIND_LABELS[x.kind] || x.kind))].join(', ');
    entry = logActivity(S, 'fill', `Filling ${plural(fills.length, 'box')} on ${host} (${kindsOf(fills)}). Hopcart doesn't click or submit anything.`, origin);
    entry.pending = `Started filling ${plural(fills.length, 'box')} on ${host} (${kindsOf(fills)}).`;
    await persist('activity');

    const expect = { origin, path: new URL(tab.url).pathname };
    let report = null;
    try {
      ({ result: report } = await runInTab(o.tabId, 'content/formfill.js', PAGE.fill, [fills, expect], o.documentId));
    } catch {
      report = null;
    }

    if (!report) {
      updateActivity(S, entry, `Started filling ${plural(fills.length, 'box')} on ${host}, then the page reloaded or moved on. Hopcart didn't click or submit anything. Check the page.`);
      await persist('activity');
      ui.overlay = { type: 'fill-result', report: { filled: [], skipped: [], stopped: 'leave', stoppedAt: '' }, lost: true, storeOrigin: o.storeOrigin, tabId: o.tabId, pageUrl: tab.url };
      return;
    }
    const k = report.filled.length;
    if (report.stopped === 'moved') {
      updateActivity(S, entry, `Didn't fill anything on ${host}: the page changed just before filling.`);
    } else if (report.stopped === 'submit') {
      updateActivity(S, entry, `Filled ${k} of ${plural(fills.length, 'box')} on ${host}, then stopped: the page tried to send the form when "${report.stoppedAt}" changed. Hopcart blocked the browser's send; the page's own code may already have reacted.`);
    } else if (report.stopped === 'user') {
      updateActivity(S, entry, `Filled ${k} of ${plural(fills.length, 'box')} on ${host}, then stopped: something tried to send the form right after your click. Hopcart blocked the browser's send; the page's own code may already have reacted.`);
    } else if (report.stopped === 'leave') {
      updateActivity(S, entry, `Filled ${k} of ${plural(fills.length, 'box')} on ${host}, then stopped: the page started to reload or leave after "${report.stoppedAt}" changed.`);
    } else if (report.stopped === 'country') {
      updateActivity(S, entry, `Set the country on ${host}. Waiting for you to check the rest of the boxes.`);
    } else {
      updateActivity(S, entry, `Filled ${plural(k, 'box')} on ${host}${k ? ` (${kindsOf(report.filled)})` : ''}. Hopcart didn't click or submit anything.`);
    }
    await persist('activity');

    if (report.stopped === 'country') {
      // The page often redraws its address boxes for the new country. Look
      // again (read-only) and let the user check the rest.
      await new Promise((r) => setTimeout(r, 700));
      let again = null;
      try {
        ({ result: again } = await runInTab(o.tabId, 'content/formfill.js', PAGE.scan, [], o.documentId));
      } catch {
        again = null;
      }
      if (again) {
        const tab2 = await chrome.tabs.get(o.tabId).catch(() => null);
        ui.overlay = previewOverlay(o.storeOrigin, again, o.documentId, o.tabId, tab2?.url || tab.url, 'Country set. Pages often change their boxes for a new country, so check the rest before Hopcart fills them.');
        return;
      }
    }

    let more = null;
    if (!report.stopped) {
      try {
        const { result: scan2 } = await runInTab(o.tabId, 'content/formfill.js', PAGE.scan, [], o.documentId);
        const rows2 = scan2 ? proposeFills(scan2, fillContext(o.storeOrigin)) : [];
        if (rows2.some((r) => r.status === 'new')) more = { scan: scan2 };
      } catch {
        /* ignore */
      }
    }
    ui.overlay = { type: 'fill-result', report, storeOrigin: o.storeOrigin, tabId: o.tabId, pageUrl: tab.url, documentId: o.documentId, more };
  } catch (e) {
    toast(friendlyInjectError(e));
  } finally {
    // Never leave a "Filling…" entry behind, whatever happened above.
    const cur = entry && S.activity.find((x) => x.id === entry.id);
    if (cur && typeof cur.pending === 'string') {
      updateActivity(S, cur, `${cur.pending} Something went wrong before Hopcart could finish, so check the page. Hopcart didn't click or submit anything.`);
      await persist('activity').catch(() => {});
    }
    ui.busy = '';
    render();
  }
}

function viewFillResult(o) {
  const r = o.report;
  const stoppedCard =
    r.stopped === 'submit'
      ? h('div', { class: 'card warn' }, h('p', {}, h('strong', { text: 'Hopcart stopped filling' })), h('p', { class: 'small', text: `The page tried to send the form when the "${r.stoppedAt}" box changed. Hopcart stopped filling and blocked the browser's send, but the page's own code may already have reacted. Check the page before you go on.` }))
      : r.stopped === 'user'
        ? h('div', { class: 'card warn' }, h('p', {}, h('strong', { text: 'Hopcart stopped filling' })), h('p', { class: 'small', text: "Something tried to send the form right after your click or key press. Hopcart stopped filling and blocked the browser's send, but the page's own code may already have reacted. Check the boxes, then press the button yourself." }))
      : r.stopped === 'leave'
        ? h('div', { class: 'card warn' }, o.lost ? null : h('p', {}, h('strong', { text: 'The page started to reload' })), h('p', { class: 'small', text: "Some pages do that by themselves when a box changes. Hopcart didn't click or submit anything. Check the page, then press Fill details again if you need to." }))
        : r.stopped === 'moved'
          ? h('div', { class: 'card warn small', text: 'The page changed just before filling, so nothing was filled. Press Fill details again.' })
          : r.stopped === 'country'
            ? h('div', { class: 'card warn small', text: "Country set. The page changed after that, so Hopcart didn't fill the other boxes. Press Fill details again to check them." })
            : null;
  return h(
    'div',
    {},
    // When the page left mid-fill, Hopcart can't know how many boxes it filled.
    h('h2', { text: o.lost ? 'The page reloaded or moved on while Hopcart was filling' : `Filled ${plural(r.filled.length, 'box')}` }),
    r.filled.length ? h('p', { class: 'small muted', text: "They have a green outline on the page. Hopcart didn't click or submit anything." }) : null,
    stoppedCard,
    r.skipped.length ? h('div', { class: 'card warn small' }, h('p', {}, h('strong', { text: 'Left alone:' })), h('ul', {}, r.skipped.map((s) => h('li', { text: `${KIND_LABELS[s.kind] || s.kind}: ${s.reason}` })))) : null,
    o.more
      ? h(
          'div',
          { class: 'card soft' },
          h('p', { text: 'The page shows more boxes Hopcart could fill.' }),
          btn('Check the new boxes', () => {
            ui.overlay = previewOverlay(o.storeOrigin, o.more.scan, o.documentId, o.tabId, o.pageUrl);
            render();
          }, { kind: 'primary', small: true })
        )
      : null,
    h(
      'div',
      { class: 'card you' },
      h('p', {}, h('strong', { text: 'Your turn' })),
      h(
        'ol',
        { class: 'small' },
        h('li', { text: 'Check every outlined box on the page. Fix anything that looks wrong.' }),
        h('li', { text: 'Choose a shipping option.' }),
        h('li', { text: 'Pay with Google Pay or your card and place the order yourself. Hopcart never presses those buttons.' }),
        h('li', { text: 'Come back and press "I placed this order".' })
      )
    ),
    h(
      'div',
      { class: 'actions' },
      o.lost
        ? null
        : btn('Remove outlines on the page', async () => {
            try {
              await runInTab(o.tabId, 'content/formfill.js', PAGE.clearMarks);
            } catch (e) {
              toast(friendlyInjectError(e));
            }
          }),
      btn('Done', () => { ui.overlay = null; ui.tab = 'checkout'; render(); }, { kind: 'primary' })
    )
  );
}

function viewOrderForm(o) {
  const items = S.cart.filter((i) => i.origin === o.origin && i.status !== 'ordered');
  const num = inputRow({ label: 'Order number (optional)', placeholder: 'e.g. #1001', maxlength: 40 });
  return h(
    'div',
    {},
    h('h2', { text: `Did you place your ${hostOf(o.origin)} order?` }),
    h('p', { class: 'small', text: "Only press this after you've paid on the store's site. Hopcart just updates your list here." }),
    h('ul', { class: 'small' }, items.map((i) => h('li', { text: `${i.title}${i.variant ? ` (${i.variant})` : ''}` }))),
    num.row,
    h(
      'div',
      { class: 'actions' },
      btn('Yes, mark as ordered', async () => {
        const dest = destinationFor(S, o.origin);
        const at = Date.now();
        for (const i of items) {
          i.status = 'ordered';
          i.orderedAt = at;
        }
        const orderNumber = clampStr(num.input.value, 40);
        S.orders.unshift({ id: uid('order'), origin: o.origin, at, orderNumber, destKind: dest?.kind || '', destLabel: dest?.label || '', items: items.map((i) => ({ title: i.title, variant: i.variant, price: i.price, currency: i.currency, qty: i.qty })) });
        logActivity(S, 'order', `You marked your ${hostOf(o.origin)} order as placed${orderNumber ? ` (${orderNumber})` : ''}.`, o.origin);
        await persist('cart', 'orders', 'activity');
        ui.overlay = null;
        ui.tab = 'checkout';
        render();
      }, { kind: 'primary', disabled: !items.length }),
      btn('Cancel', closeOverlay)
    )
  );
}

function viewOrders() {
  return h(
    'div',
    {},
    h('h3', { text: 'Placed orders' }),
    S.orders.map((ord) => {
      const lines = declarationLines(ord.items);
      return h(
        'div',
        { class: 'card soft' },
        h('div', { class: 'card-head' }, h('strong', { text: hostOf(ord.origin) }), h('span', { class: 'small muted', text: timeAgo(ord.at) })),
        ord.orderNumber ? h('p', { class: 'small', text: `Order ${ord.orderNumber}` }) : null,
        ord.destLabel ? h('p', { class: 'small', text: `Shipping to ${ord.destLabel}` }) : null,
        ord.destKind === 'forwarder'
          ? h(
              'div',
              {},
              h(
                'ul',
                { class: 'plain small' },
                statusLine('info', "When it reaches your forwarder, you'll usually declare what's inside. Lines to copy are below."),
                statusLine('info', `Combine or ship separately: ${S.plan.combine ? { together: 'together', separate: 'separately', later: 'decide when it arrives' }[S.plan.combine] : 'not decided yet'}.`),
                statusLine('you', "You pay the forwarder's shipping yourself on its website.")
              ),
              h('pre', { class: 'data', text: lines.join('\n') }),
              btn('Copy lines', async () => {
                try {
                  await navigator.clipboard.writeText(lines.join('\n'));
                  toast('Copied.');
                } catch {
                  toast('Select the text above and copy it.');
                }
              }, { small: true })
            )
          : null
      );
    }),
    btn('Clear placed orders', () => {
      ui.overlay = { type: 'confirm', title: 'Clear placed orders?', text: 'This removes the order history and the ordered items from Hopcart. It does nothing on any store.', yes: 'Clear', danger: true, onYes: async () => {
        S.orders = [];
        S.cart = S.cart.filter((i) => i.status !== 'ordered');
        logActivity(S, 'order', 'You cleared your placed orders.');
        await persist('orders', 'cart', 'activity');
        closeOverlay();
      } };
      render();
    }, { small: true, kind: 'link' })
  );
}

// ---------- Activity ----------

function viewActivity() {
  return h(
    'section',
    { class: 'view' },
    h('h2', { text: 'Everything Hopcart did' }),
    h('p', { class: 'small muted', text: 'Saved on this computer only.' }),
    S.activity.length ? h('ul', { class: 'plain log' }, S.activity.map((a) => h('li', {}, h('time', { text: timeAgo(a.ts) }), h('span', { text: a.text })))) : h('p', { class: 'muted', text: 'Nothing yet.' }),
    S.activity.length
      ? btn('Clear log', () => {
          ui.overlay = { type: 'confirm', title: 'Clear the activity log?', text: 'This only deletes the history list.', yes: 'Clear', danger: true, onYes: async () => {
            S.activity = [];
            await persist('activity');
            closeOverlay();
          } };
          render();
        }, { small: true, kind: 'link' })
      : null
  );
}

// ---------- Settings ----------

// Unsaved typing in Settings, kept when the panel redraws (until you press
// that card's Save). Lives in memory only, never saved.
const drafts = new Map();

function keepDraft(key, field) {
  const el = field.input;
  if (drafts.has(key)) {
    if (el.type === 'checkbox') el.checked = drafts.get(key);
    else el.value = drafts.get(key);
  }
  const note = () => drafts.set(key, el.type === 'checkbox' ? el.checked : el.value);
  el.addEventListener('input', note);
  el.addEventListener('change', note);
  return field;
}

function dropDrafts(prefix) {
  for (const k of [...drafts.keys()]) if (k.startsWith(prefix)) drafts.delete(k);
}

function grid2(a, b) {
  return h('div', { class: 'grid2' }, a, b);
}

function countryOptions() {
  return [{ value: '', text: 'Choose…' }, ...COUNTRIES.map((c) => ({ value: c.code, text: c.name }))];
}

function addressInputs(a, line2Hint, draftPrefix = '') {
  const d = (key, field) => (draftPrefix ? keepDraft(`${draftPrefix}${key}`, field) : field);
  const line1 = d('line1', inputRow({ label: 'Address line 1', value: a.line1, maxlength: 120 }));
  const line2 = d('line2', inputRow({ label: 'Address line 2', value: a.line2, maxlength: 120, hint: line2Hint }));
  const city = d('city', inputRow({ label: 'City', value: a.city, maxlength: 80 }));
  const region = d('region', inputRow({ label: 'State / district', value: a.region, maxlength: 80 }));
  const postal = d('postal', inputRow({ label: 'ZIP / postal code', value: a.postal, maxlength: 20 }));
  const country = d('country', selectRow({ label: 'Country', value: a.country, options: countryOptions() }));
  return {
    rows: [line1.row, line2.row, grid2(city.row, region.row), grid2(postal.row, country.row)],
    read: () => ({
      line1: clampStr(line1.input.value, 120),
      line2: clampStr(line2.input.value, 120),
      city: clampStr(city.input.value, 80),
      region: clampStr(region.input.value, 80),
      postal: clampStr(postal.input.value, 20),
      country: country.input.value,
    }),
  };
}

function viewSettings() {
  return h('section', { class: 'view' }, h('h2', { class: 'sr-only', text: 'Settings' }), settingsProfile(), settingsForwarders(), settingsCustoms(), settingsAI(), settingsSites(), settingsData());
}

function settingsProfile() {
  const first = keepDraft('profile.first', inputRow({ label: 'First name', value: S.profile.firstName, maxlength: 60 }));
  const last = keepDraft('profile.last', inputRow({ label: 'Last name', value: S.profile.lastName, maxlength: 60 }));
  const email = keepDraft('profile.email', inputRow({ label: 'Email', type: 'email', value: S.profile.email, maxlength: 120 }));
  const phone = keepDraft('profile.phone', inputRow({ label: 'Phone', type: 'tel', value: S.profile.phone, maxlength: 30, hint: 'Include your country code, for example +972 or +44.' }));
  const home = addressInputs(S.home, 'Apartment, floor, etc. (optional)', 'profile.home.');
  return h(
    'div',
    { class: 'card' },
    h('h3', { text: 'Your details' }),
    h('p', { class: 'hint', text: 'Used only to fill checkout boxes after you approve. Never sent to an AI.' }),
    grid2(first.row, last.row),
    email.row,
    phone.row,
    h('h3', { text: 'Home address' }),
    home.rows,
    h('div', { class: 'actions' }, btn('Save details', async () => {
      S.profile = { firstName: clampStr(first.input.value, 60), lastName: clampStr(last.input.value, 60), email: clampStr(email.input.value, 120), phone: clampStr(phone.input.value, 30) };
      S.home = home.read();
      dropDrafts('profile.');
      if (!S.settings.country && S.home.country) S.settings.country = S.home.country;
      logActivity(S, 'settings', 'You updated your details and home address.');
      await persist('profile', 'home', 'settings', 'activity');
      toast('Saved.');
      render();
    }, { kind: 'primary' }))
  );
}

function settingsForwarders() {
  return h(
    'div',
    { class: 'card' },
    h('h3', { text: 'Package forwarders' }),
    h('p', { class: 'hint', text: "If a store won't ship to you, a forwarder gives you an address in its country and sends the package on. Copy the exact address it gives you, including your suite number." }),
    S.forwarders.length
      ? S.forwarders.map((f) => h('div', { class: 'item' }, h('div', {}, h('div', { class: 't', text: f.label }), h('div', { class: 'v', text: addressLine(f) })), h('div', { class: 'actions end', style: 'margin-top:0' }, btn('Edit', () => { ui.overlay = { type: 'forwarder-form', fwd: { ...f } }; render(); }, { small: true }), btn('Delete', () => deleteForwarder(f), { small: true, kind: 'danger' }))))
      : h('p', { class: 'small muted', text: 'None saved yet.' }),
    h('div', { class: 'actions' }, btn('+ Add forwarder', () => { ui.overlay = { type: 'forwarder-form', fwd: { id: '', label: '', line1: '', line2: '', city: '', region: '', postal: '', country: 'US' } }; render(); }))
  );
}

function deleteForwarder(f) {
  ui.overlay = {
    type: 'confirm',
    title: `Delete ${f.label}?`,
    text: 'Stores set to ship to this forwarder will go back to "not chosen".',
    yes: 'Delete',
    danger: true,
    onYes: async () => {
      S.forwarders = S.forwarders.filter((x) => x.id !== f.id);
      for (const [o, v] of Object.entries(S.plan.shipTo)) if (v === `fwd:${f.id}`) delete S.plan.shipTo[o];
      logActivity(S, 'settings', `You deleted the forwarder "${f.label}".`);
      await persist('forwarders', 'plan', 'activity');
      closeOverlay();
    },
  };
  render();
}

function viewForwarderForm(o) {
  const f = o.fwd;
  const label = inputRow({ label: "Forwarder's name", value: f.label, placeholder: 'e.g. Shipito', maxlength: 40, hint: "The company's name, not yours. If you turn on an online AI, this name (never the address) is part of what it sees." });
  const addr = addressInputs(f, 'Your suite / unit number goes here, e.g. "Suite #ABC123". Without it the forwarder can\'t match the package to you.');
  return h(
    'div',
    {},
    h('h2', { text: f.id ? 'Edit forwarder' : 'Add a forwarder' }),
    label.row,
    addr.rows,
    h(
      'div',
      { class: 'actions' },
      btn('Save', async () => {
        if (!saveForwarder(f.id, clampStr(label.input.value, 40), addr.read())) return;
        await persist('forwarders', 'activity');
        closeOverlay();
      }, { kind: 'primary' }),
      btn('Cancel', closeOverlay)
    )
  );
}

function settingsCustoms() {
  const st = S.settings;
  const country = keepDraft('customs.country', selectRow({ label: 'Destination country', value: st.country || S.home.country, options: countryOptions() }));
  const limit = keepDraft('customs.limit', inputRow({ label: 'Duty-free limit', type: 'number', value: st.dutyFreeLimit ?? '', min: 0, step: 1, placeholder: 'e.g. 75' }));
  const cur = keepDraft('customs.cur', selectRow({ label: 'Limit currency', value: st.dutyFreeCurrency, options: CURRENCIES.map((c) => ({ value: c, text: c })) }));
  const note = keepDraft('customs.note', textareaRow({ label: 'Customs notes (optional)', value: st.customsNote, maxlength: 300, placeholder: 'e.g. Limit is for goods only; same-seller packages within 72 h count together', hint: 'Sent to the AI if you turn it on, so keep personal details out.' }));
  const deadline = keepDraft('customs.deadline', inputRow({ label: 'Target delivery date (optional)', type: 'date', value: st.deadline }));
  return h(
    'div',
    { class: 'card' },
    h('h3', { text: 'Customs and timing' }),
    h('p', { class: 'hint', text: "Look up your country's current personal-import limit on your customs authority's website. Hopcart doesn't guess it." }),
    country.row,
    grid2(limit.row, cur.row),
    note.row,
    deadline.row,
    h('div', { class: 'actions' }, btn('Save', async () => {
      const v = parseFloat(limit.input.value);
      S.settings.country = country.input.value;
      S.settings.dutyFreeLimit = Number.isFinite(v) && v > 0 ? round2(v) : null;
      S.settings.dutyFreeCurrency = cur.input.value;
      S.settings.customsNote = clampStr(note.input.value, 300);
      S.settings.deadline = /^\d{4}-\d{2}-\d{2}$/.test(deadline.input.value) ? deadline.input.value : '';
      dropDrafts('customs.');
      logActivity(S, 'settings', 'You updated customs and timing settings.');
      await persist('settings', 'activity');
      toast('Saved.');
      render();
    }, { kind: 'primary' }))
  );
}

function settingsAI() {
  const ai = S.settings.ai;
  let chosen = drafts.get('ai.provider') ?? ai.provider;
  const descriptions = {
    none: 'Hopcart asks rule-based questions. Nothing is sent anywhere.',
    builtin: 'Free. Runs on this computer, so nothing leaves your device. Needs a recent Chrome (or Edge) on a fairly powerful desktop, roughly 22 GB of free disk and a good graphics card or 16 GB of RAM.',
    gemini: 'Free tier with a Google AI Studio key. On the free tier, Google may use what you send to improve its products.',
    anthropic: 'Pay-as-you-go with an Anthropic API key. Each plan is one small request, usually about a cent or less with Haiku.',
  };
  const geminiKey = keepDraft('ai.geminiKey', inputRow({ label: 'Gemini API key', type: 'password', value: ai.geminiKey, maxlength: 200, hint: 'Get one at aistudio.google.com/apikey. Stored on this computer only.' }));
  const geminiModel = keepDraft('ai.geminiModel', inputRow({ label: 'Model (optional)', value: ai.geminiModel, maxlength: 80, hint: 'Leave empty to pick a current "Flash" model automatically.' }));
  const claudeKey = keepDraft('ai.claudeKey', inputRow({ label: 'Anthropic API key', type: 'password', value: ai.anthropicKey, maxlength: 300, hint: 'Get one at platform.claude.com. Stored on this computer only.' }));
  const claudeModel = keepDraft('ai.claudeModel', inputRow({ label: 'Model', value: ai.anthropicModel, maxlength: 80 }));
  const confirm = keepDraft('ai.confirm', { input: h('input', { type: 'checkbox', checked: ai.confirmEachSend, id: 'ai-confirm' }) }).input;
  const status = h('p', { class: 'small muted' });
  const extra = h('div', {});
  const cards = h('div', {});

  const drawExtra = () => {
    clear(extra);
    if (chosen === 'gemini') extra.append(geminiKey.row, geminiModel.row);
    if (chosen === 'anthropic') extra.append(claudeKey.row, claudeModel.row);
    if (chosen === 'gemini' || chosen === 'anthropic') extra.append(h('label', { class: 'check', for: 'ai-confirm' }, confirm, h('span', { class: 'small', text: 'Show me exactly what will be sent, every time' })));
  };
  const drawCards = () => {
    clear(cards);
    for (const [id, p] of Object.entries(PROVIDERS)) {
      const radio = h('input', { type: 'radio', name: 'ai-provider', value: id, checked: chosen === id, onChange: () => { chosen = id; drafts.set('ai.provider', id); drawCards(); drawExtra(); status.textContent = ''; } });
      cards.append(h('label', { class: `radio-card${chosen === id ? ' on' : ''}` }, radio, h('span', {}, h('strong', { text: p.label }), h('span', { class: 'small muted', text: descriptions[id] }))));
    }
  };
  drawCards();
  drawExtra();

  const collect = () => ({
    ...S.settings.ai,
    provider: chosen,
    geminiKey: geminiKey.input.value.trim(),
    geminiModel: geminiModel.input.value.trim(),
    anthropicKey: claudeKey.input.value.trim(),
    anthropicModel: claudeModel.input.value.trim() || 'claude-haiku-5-5',
    confirmEachSend: confirm.checked,
  });

  const save = async () => {
    S.settings.ai = collect();
    dropDrafts('ai.');
    logActivity(S, 'settings', `You set the AI to: ${PROVIDERS[chosen].label}.`);
    await persist('settings', 'activity');
    toast('Saved.');
  };

  // Called straight from a click so Chrome can show its permission prompt.
  const test = () => {
    const cfg = collect();
    const host = PROVIDERS[cfg.provider]?.host;
    const run = async () => {
      status.textContent = 'Checking…';
      try {
        const r = await testProvider(cfg);
        status.textContent = r.message;
        if (r.ok && r.model && cfg.provider === 'gemini' && !cfg.geminiModel) geminiModel.input.placeholder = r.model;
      } catch (e) {
        status.textContent = e?.message || String(e);
      }
    };
    if (host) chrome.permissions.request({ origins: [host] }).then((ok) => (ok ? run() : (status.textContent = 'Hopcart needs your OK to contact the AI service.')), () => (status.textContent = "Your browser didn't allow that."));
    else run();
  };

  return h(
    'div',
    { class: 'card' },
    h('h3', { text: 'AI (optional)' }),
    h('p', { class: 'hint', text: 'The AI suggests planning questions and, with your own Gemini or Claude key, checks live forwarder prices when you ask. It never sees your name, contact details or addresses, and it cannot click, type or open anything.' }),
    cards,
    extra,
    h('div', { class: 'actions' }, btn('Save AI settings', save, { kind: 'primary' }), btn('Test', test)),
    status
  );
}

function settingsSites() {
  const list = h('div', {}, h('p', { class: 'small muted', text: 'Loading…' }));
  chrome.permissions.getAll().then((p) => {
    clear(list);
    const origins = p.origins || [];
    if (!origins.length) {
      list.append(h('p', { class: 'small muted', text: 'No sites yet. Hopcart asks before it reads any store.' }));
      return;
    }
    const aiHosts = new Set(Object.values(PROVIDERS).map((x) => x.host).filter(Boolean));
    for (const pattern of origins) {
      const origin = pattern.replace(/\/\*$/, '');
      const all = /^\*:|:\/\/\*\/|<all_urls>/.test(pattern);
      list.append(
        h(
          'div',
          { class: 'item' },
          h('div', {}, h('div', { class: 't', text: all ? 'All websites' : hostOf(origin) }), h('div', { class: 'v', text: all ? 'Every site (Hopcart never asks for this; remove it)' : aiHosts.has(pattern) ? 'AI service' : 'Store' })),
          btn('Remove', async () => {
            const ok = await chrome.permissions.remove({ origins: [pattern] });
            if (ok) {
              logActivity(S, 'site', `You removed Hopcart's access to ${all ? 'all websites' : hostOf(origin)}.`, all ? '' : origin);
              await persist('activity');
              await refreshSite();
              render();
            }
          }, { small: true, kind: 'danger' })
        )
      );
    }
  });
  return h('div', { class: 'card' }, h('h3', { text: 'Sites Hopcart can read' }), h('p', { class: 'hint', text: 'Hopcart can only read pages on these sites, and only when you press one of its buttons.' }), list);
}

function settingsData() {
  return h(
    'div',
    { class: 'card' },
    h('h3', { text: 'Your data' }),
    h('p', { class: 'hint', text: 'Everything is stored in your browser on this computer. Nothing is synced or sent to Hopcart.' }),
    h(
      'div',
      { class: 'actions' },
      btn('See everything Hopcart stores', () => { ui.overlay = { type: 'export' }; render(); }),
      btn('Delete everything', () => {
        ui.overlay = {
          type: 'confirm',
          title: 'Delete everything?',
          text: 'This deletes your details, addresses, list, plan, orders, AI keys and activity from Hopcart, and removes its access to all sites. It does nothing on any store.',
          yes: 'Delete everything',
          danger: true,
          onYes: async () => {
            const p = await chrome.permissions.getAll();
            const origins = p.origins || [];
            if (origins.length) await chrome.permissions.remove({ origins }).catch(() => {});
            await wipeAll();
            drafts.clear();
            S = mergeDefaults({});
            ui.overlay = null;
            ui.tab = 'cart';
            await refreshSite();
            render();
          },
        };
        render();
      }, { kind: 'danger' })
    ),
    h('p', { class: 'small muted' }, `Hopcart ${VERSION} · `, btn('What Hopcart does and never does', () => { ui.overlay = { type: 'safety' }; render(); }, { kind: 'link', small: true }))
  );
}

function viewExport() {
  return h(
    'div',
    {},
    h('h2', { text: 'Everything Hopcart stores' }),
    h('p', { class: 'small muted', text: 'API keys are partly hidden here.' }),
    h('pre', { class: 'data', text: JSON.stringify(redactedForExport(S), null, 2) }),
    h('div', { class: 'actions' }, btn('Back', closeOverlay, { kind: 'primary' }))
  );
}

// ---------- start ----------

async function handleInvoked(inv) {
  if (!inv || (myWindowId != null && inv.windowId !== myWindowId)) return; // another window's click
  await refreshSite();
  renderSiteBar();
  if (inv.handled || inv.intent !== 'add' || Date.now() - inv.at > 15000) return;
  if (site.tabId !== inv.tabId) return; // you've switched tabs since
  await chrome.storage.session.set({ invoked: { ...inv, handled: true } });
  if (S?.onboarded) startAddItem();
}

async function start() {
  try {
    myWindowId = (await chrome.windows.getCurrent()).id;
  } catch {
    myWindowId = null;
  }
  S = await loadState();
  if (closeStalePending(S)) await persist('activity');
  await refreshSite();
  render();
  const { invoked } = await chrome.storage.session.get('invoked');
  if (invoked) handleInvoked(invoked);

  chrome.tabs.onActivated.addListener(refreshSiteSoon);
  chrome.tabs.onUpdated.addListener((tabId, info) => {
    if (tabId === site.tabId && (info.status === 'complete' || info.url)) refreshSiteSoon();
  });
  chrome.windows?.onFocusChanged?.addListener(refreshSiteSoon);
  chrome.permissions.onAdded.addListener(refreshSiteSoon);
  chrome.permissions.onRemoved.addListener(refreshSiteSoon);
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'session' && changes.invoked?.newValue && !changes.invoked.newValue.handled) handleInvoked(changes.invoked.newValue);
    if (area === 'local' && !document.hasFocus()) {
      S = await loadState(); // changed in another window
      render();
    }
  });
}

start();
