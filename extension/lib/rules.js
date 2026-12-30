// Planning questions that come from simple rules on this device.
// They work with no AI at all. Pure functions: (state) -> questions/notes.

import { countryName, regionDisplay } from './countries.js';
import { formatMoney, hostOf, round2, formatDate } from './util.js';

const APPAREL_RE = /\b(t-?shirt|tee|shirt|hoodie|sweat(shirt|pants)?|jacket|pants|jeans|shorts|dress|skirt|sneakers?|shoes?|boots?|socks|hat|cap|beanie|jersey|crewneck|longsleeve|long sleeve|tank)\b/i;

/** Active (not yet ordered) cart items grouped by store, in the order added. */
export function storesInCart(cart) {
  const map = new Map();
  for (const item of cart || []) {
    if (item.status === 'ordered') continue;
    if (!map.has(item.origin)) {
      map.set(item.origin, { origin: item.origin, name: item.storeName || hostOf(item.origin), items: [], platform: item.platform || '' });
    }
    map.get(item.origin).items.push(item);
  }
  const stores = [...map.values()];
  for (const s of stores) {
    const currencies = new Set(s.items.map((i) => i.currency || ''));
    s.mixedCurrency = currencies.size > 1;
    s.currency = s.mixedCurrency ? '' : [...currencies][0] || '';
    s.subtotal = round2(s.items.reduce((sum, i) => sum + (Number(i.price) || 0) * (Number(i.qty) || 1), 0));
    if (!s.platform) s.platform = s.items.find((i) => i.platform)?.platform || '';
  }
  return stores;
}

export function forwarderShortLabel(f) {
  const place = [f.city, regionDisplay(f.region, f.country)].filter(Boolean).join(', ');
  return place ? `${f.label} (${place})` : f.label;
}

/** One-line address for display and verification. */
export function addressLine(a) {
  if (!a) return '';
  return [a.line1, a.line2, a.city, regionDisplay(a.region, a.country), a.postal, countryName(a.country) || a.country]
    .filter((x) => String(x || '').trim())
    .join(', ');
}

function destinationCountryName(state) {
  return countryName(state.settings.country || state.home.country) || 'your country';
}

export function isForwarded(state, origin) {
  return String(state.plan.shipTo[origin] || '').startsWith('fwd:');
}

/**
 * Questions from rules. Each question:
 * { id, source:'rules', store, text, why, options:[{id,label,effect}] }
 * effect: null | {type:'ship_to'|'billing'|'combine', store?, value}
 */
export function buildRuleQuestions(state) {
  const qs = [];
  const stores = storesInCart(state.cart);
  const country = destinationCountryName(state);

  for (const s of stores) {
    const options = [{ id: 'home', label: `Yes, ship to my home in ${country}`, effect: { type: 'ship_to', store: s.origin, value: 'home' } }];
    for (const f of state.forwarders) {
      options.push({ id: `fwd:${f.id}`, label: `No, use ${forwarderShortLabel(f)}`, effect: { type: 'ship_to', store: s.origin, value: `fwd:${f.id}` } });
    }
    // Opens the comparison in this same card (see viewPicker in sidepanel.js).
    options.push({ id: 'need', label: state.forwarders.length ? 'No, compare other forwarders' : 'No, I need a forwarder', effect: { type: 'ship_to', store: s.origin, value: '' } });
    options.push({ id: 'unsure', label: "Not sure yet, I'll check the store's shipping page", effect: { type: 'ship_to', store: s.origin, value: '' } });
    qs.push({
      id: `ship:${s.origin}`,
      source: 'rules',
      store: s.origin,
      text: `Does ${s.name} ship to ${country}?`,
      why: state.forwarders.length
        ? "If it doesn't, Hopcart will fill in your forwarder's address at checkout instead of your home address."
        : "If it doesn't, a package forwarder can receive it and send it on to you. Choose No to compare a few right here.",
      options,
    });
  }

  // Billing address for orders going to a forwarder.
  for (const s of stores) {
    if (!isForwarded(state, s.origin)) continue;
    qs.push({
      id: `billing:${s.origin}`,
      source: 'rules',
      store: s.origin,
      text: `At ${s.name}'s payment step, should Hopcart offer to fill your home address as the billing address?`,
      why: 'Cards usually expect the billing address your bank has on file, which is often your home, not the forwarder. Hopcart only fills billing boxes if you choose this, and never card details.',
      options: [
        { id: 'home', label: 'Yes, offer my home address for billing', effect: { type: 'billing', store: s.origin, value: 'home' } },
        { id: 'self', label: "No, I'll handle billing myself", effect: { type: 'billing', store: s.origin, value: 'self' } },
      ],
    });
  }

  // Over the duty-free limit (same currency only).
  const limit = Number(state.settings.dutyFreeLimit);
  if (limit > 0) {
    for (const s of stores) {
      if (s.mixedCurrency || s.currency !== state.settings.dutyFreeCurrency) continue;
      if (s.subtotal > limit) {
        qs.push({
          id: `duty:${s.origin}:${s.subtotal}`,
          source: 'rules',
          store: s.origin,
          text: `Items from ${s.name} come to ${formatMoney(s.subtotal, s.currency)}, over your ${formatMoney(limit, s.currency)} duty-free limit. What do you want to do?`,
          why: 'Above the limit, import tax or VAT may apply. Some countries count shipping, or add up orders from the same seller, so check your customs authority.',
          options: [
            { id: 'keep', label: "Keep it, I'm OK paying tax", effect: null },
            { id: 'trim', label: "I'll remove something to get under", effect: null },
          ],
        });
      }
    }
  }

  // Combining packages at the forwarder.
  const forwardedStores = stores.filter((s) => isForwarded(state, s.origin));
  const forwardedItems = forwardedStores.reduce((n, s) => n + s.items.length, 0);
  if (forwardedStores.length >= 2 || forwardedItems >= 2) {
    const sameCur = new Set(forwardedStores.map((s) => s.currency));
    let valueNote = '';
    if (sameCur.size === 1 && !forwardedStores.some((s) => s.mixedCurrency)) {
      const cur = forwardedStores[0].currency;
      const total = round2(forwardedStores.reduce((n, s) => n + s.subtotal, 0));
      valueNote = ` Everything going to your forwarder adds up to ${formatMoney(total, cur)}`;
      if (limit > 0 && cur === state.settings.dutyFreeCurrency) {
        valueNote += total > limit ? `, which is over your ${formatMoney(limit, cur)} limit if shipped as one box.` : `, under your ${formatMoney(limit, cur)} limit.`;
      } else valueNote += '.';
    }
    qs.push({
      id: 'combine',
      source: 'rules',
      store: '',
      text: 'Your forwarder may receive more than one package. Ship them on together or separately?',
      why: `Combining usually costs less per item, but the box's total value is what customs sees.${valueNote}`,
      options: [
        { id: 'separate', label: 'Separately', effect: { type: 'combine', value: 'separate' } },
        { id: 'together', label: 'Together in one box', effect: { type: 'combine', value: 'together' } },
        { id: 'later', label: 'Decide when they arrive (compare prices then)', effect: { type: 'combine', value: 'later' } },
      ],
    });
  }

  // Clothing saved without a size.
  for (const s of stores) {
    for (const item of s.items) {
      if (!String(item.variant || '').trim() && APPAREL_RE.test(item.title || '')) {
        qs.push({
          id: `size:${item.id}`,
          source: 'rules',
          store: s.origin,
          text: `No size is saved for "${item.title}". Did you pick the right size on the store page?`,
          why: 'Hopcart copies what the page showed. Returns across borders are slow and expensive.',
          options: [
            { id: 'yes', label: 'Yes, the size is right', effect: null },
            { id: 'fix', label: "I'll edit the item in Cart", effect: null },
          ],
        });
      }
    }
  }

  return qs;
}

/** Informational notes (not questions) for the Plan tab. level: ok | warn | info */
export function buildNotes(state) {
  const notes = [];
  const stores = storesInCart(state.cart);
  const limit = Number(state.settings.dutyFreeLimit);
  if (limit > 0) {
    for (const s of stores) {
      if (s.mixedCurrency) {
        notes.push({ level: 'info', text: `${s.name}: items are in different currencies, so Hopcart can't compare them with your duty-free limit.` });
        continue;
      }
      if (s.currency !== state.settings.dutyFreeCurrency) {
        notes.push({ level: 'info', text: `${s.name}: prices are in ${s.currency || 'an unknown currency'} and your limit is in ${state.settings.dutyFreeCurrency}, so Hopcart can't compare them.` });
        continue;
      }
      if (s.subtotal <= limit) {
        const close = s.subtotal >= limit * 0.85;
        notes.push({
          level: close ? 'warn' : 'ok',
          text: `${s.name}: ${formatMoney(s.subtotal, s.currency)} in items, under your ${formatMoney(limit, s.currency)} duty-free limit${close ? '. It\'s close, so check whether your country counts shipping too.' : '.'}`,
        });
      }
    }
  } else if (stores.length) {
    notes.push({ level: 'info', text: 'Add your duty-free limit in Settings and Hopcart will compare each store\'s total with it.' });
  }
  if (state.settings.deadline && stores.length) {
    notes.push({ level: 'info', text: `Target date ${formatDate(state.settings.deadline)}. Leave time for the store to ship, the forwarder to receive and send it, and customs.` });
  }
  if (!state.forwarders.length && stores.length) {
    notes.push({ level: 'info', text: 'No forwarder saved yet. If a store won\'t ship to you, answer "No, I need a forwarder" below.' });
  }
  return notes;
}
