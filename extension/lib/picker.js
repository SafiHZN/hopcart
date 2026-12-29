// Helps you choose a package forwarder for this cart. Pure functions: they
// compare the built-in facts on this device, with no AI and no network.

import { storesInCart } from './rules.js';
import { COUNTRIES } from './countries.js';
import { hostOf, formatMoney, round2 } from './util.js';

export const WEIGHTS = [0.5, 1, 2, 5, 10];
const KG_PER_ITEM = 0.5; // a starting guess; the panel lets you change it

const TLD_COUNTRY = { uk: 'GB' };
const CURRENCY_COUNTRY = { USD: 'US', GBP: 'GB', ILS: 'IL', CAD: 'CA', AUD: 'AU', JPY: 'JP', CHF: 'CH', SEK: 'SE', NOK: 'NO', DKK: 'DK', PLN: 'PL', NZD: 'NZ', KRW: 'KR', INR: 'IN', HKD: 'HK', SGD: 'SG', MXN: 'MX', BRL: 'BR' };
// Country endings that stores everywhere use as ordinary names (shop.co, brand.io).
const GENERIC_TLDS = new Set(['co', 'io', 'ai', 'me', 'tv', 'cc', 'ly', 'gg', 'to', 'fm', 'la', 'vc', 'sh', 'ac']);

/** Best guess at the country a store ships from (ISO code), or ''. */
export function guessStoreCountry(store) {
  const tld = hostOf(store.origin).split('.').pop().toLowerCase();
  if (TLD_COUNTRY[tld]) return TLD_COUNTRY[tld];
  if (!GENERIC_TLDS.has(tld)) {
    const code = tld.toUpperCase();
    if (COUNTRIES.some((c) => c.code === code)) return code;
  }
  return CURRENCY_COUNTRY[store.currency] || '';
}

export function routeFacts(facts, from, to) {
  const key = `${from}>${to}`;
  return from && to && Object.hasOwn(facts, key) ? facts[key] : null;
}

/**
 * What the comparison is about: where the store ships from, where you are, and
 * roughly what would travel. Counts every store in the cart in the same
 * country that you haven't set to ship home.
 */
export function pickerContext(state, origin) {
  const saved = state.plan.picker?.[origin] || {};
  const stores = storesInCart(state.cart);
  const store = stores.find((s) => s.origin === origin);
  const from = saved.from || (store ? guessStoreCountry(store) : '');
  const fromOf = (s) => state.plan.picker?.[s.origin]?.from || guessStoreCountry(s);
  const together = stores.filter((s) => s.origin === origin || (state.plan.shipTo[s.origin] !== 'home' && from && fromOf(s) === from));
  const items = together.reduce((n, s) => n + s.items.reduce((k, i) => k + (Number(i.qty) || 1), 0), 0);
  const guess = WEIGHTS.find((w) => w >= items * KG_PER_ITEM) || WEIGHTS.at(-1);
  const currencies = new Set(together.map((s) => s.currency));
  const oneCurrency = currencies.size === 1 && !together.some((s) => s.mixedCurrency);
  return {
    from,
    to: state.settings.country || state.home.country || '',
    kg: WEIGHTS.includes(saved.kg) ? saved.kg : guess,
    packages: together.length,
    items,
    value: oneCurrency ? { amount: round2(together.reduce((n, s) => n + s.subtotal, 0)), currency: [...currencies][0] } : null,
  };
}

/** The cheapest published shipping rate that covers this weight, or null. */
export function rateFor(f, kg) {
  return (f.rates || []).filter((r) => r.maxKg >= kg).sort((a, b) => a.maxKg - b.maxKg || a.amount - b.amount)[0] || null;
}

/**
 * A plan's fees for this cart, before shipping: sign-up, one month, each
 * package, and combining them into one box if there are several. A combining
 * fee counts once per package, the highest it can be where the site doesn't
 * say (`atMost`). `missing` lists fees the site doesn't publish.
 */
export function planFees(f, plan, ctx) {
  const missing = [];
  const parts = [];
  const add = (name, v, times = 1) => {
    if (!v) missing.push(name);
    else if (v.amount) parts.push({ amount: v.amount * times, currency: v.currency });
  };
  add('sign-up fee', f.signupFee);
  add('monthly fee', plan.monthlyFee);
  add('package fee', plan.perPackageFee, ctx.packages);
  const combining = ctx.packages > 1 && plan.combines === true;
  if (combining) add('combining fee', plan.combineFee, ctx.packages);
  if (combining && plan.combineBaseFee) add('combining fee', plan.combineBaseFee);
  const currency = parts[0]?.currency || f.signupFee?.currency || plan.monthlyFee?.currency || '';
  return {
    amount: parts.every((p) => p.currency === currency) ? round2(parts.reduce((n, p) => n + p.amount, 0)) : null,
    currency,
    missing,
    atMost: combining && !!plan.combineFee?.amount && !/per package/i.test(plan.combineFee.note || ''),
  };
}

const byScore = (score) => (a, b) => {
  const x = score(a);
  const y = score(b);
  const i = x.findIndex((v, k) => v !== y[k]);
  return i < 0 ? 0 : x[i] - y[i];
};

/**
 * Forwarders for this cart, best fit first, each with its best plan, and one
 * plain sentence about the first. Order: can combine (only if you have several
 * packages), publishes all its fees, lowest fees, longest free storage.
 * Shipping counts only when every forwarder publishes a price for this weight:
 * otherwise the ones that do would look better or worse just for saying so.
 */
export function compareForwarders(route, ctx) {
  const list = route?.forwarders || [];
  const several = ctx.packages > 1;
  const withShipping = list.length > 0 && list.every((f) => rateFor(f, ctx.kg));
  const main = list[0]?.signupFee?.currency || list[0]?.plans[0]?.monthlyFee?.currency || '';
  const score = (r) => {
    const priced = r.fees.amount != null && r.fees.currency === main && (!withShipping || r.rate.currency === main);
    return [several && r.plan.combines !== true ? 1 : 0, priced && !r.fees.missing.length ? 0 : 1, priced ? r.cost : Infinity, -(r.plan.freeStorageDays || 0)];
  };
  const rows = list
    .map((f) => {
      const rate = rateFor(f, ctx.kg);
      const plans = f.plans.map((plan) => {
        const fees = planFees(f, plan, ctx);
        return { f, plan, fees, rate, cost: fees.amount == null ? null : round2(fees.amount + (withShipping ? rate.amount : 0)) };
      });
      return plans.sort(byScore(score))[0];
    })
    .sort(byScore(score));

  const best = rows[0];
  // Nothing to recommend if even the first can't be compared on its fees.
  if (!best || best.cost == null || best.fees.missing.length || (several && best.plan.combines !== true)) return { rows, withShipping, reason: '' };
  const others = rows.slice(1).filter((r) => r.cost != null && !r.fees.missing.length && (!several || r.plan.combines === true));
  const lowest = others.length > 0 && others.every((r) => r.cost > best.cost && !r.fees.atMost);
  const price = best.cost ? `${best.fees.atMost ? 'up to' : 'about'} ${formatMoney(best.cost, best.fees.currency)}` : 'no';
  const what = withShipping ? (best.cost ? 'in fees and shipping' : 'fees or shipping cost') : best.cost ? 'in fees' : 'fees';
  let reason = `${price} ${what} for ${several ? `${ctx.packages} packages combined into one box` : 'one package'}`;
  if (others.length) reason += lowest ? ', the lowest here' : ', among the lowest here';
  if (best.plan.freeStorageDays) reason += `, with ${best.plan.freeStorageDays} days of free storage`;
  return { rows, withShipping, reason: `${reason[0].toUpperCase()}${reason.slice(1)}.${withShipping ? '' : ' Shipping is extra.'}` };
}

export function feeText(v) {
  if (!v) return 'not published';
  const base = v.amount ? formatMoney(v.amount, v.currency) : 'free';
  return v.note ? `${base} (${v.note})` : base;
}
