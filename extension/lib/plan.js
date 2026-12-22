// Turns answers into a plan: where each store ships, which billing address to
// offer, and a plain checklist. Pure functions over the state object.

import { buildRuleQuestions, storesInCart, addressLine, forwarderShortLabel, isForwarded } from './rules.js';
import { formatMoney, hostOf } from './util.js';

export function allQuestions(state) {
  const origins = new Set(storesInCart(state.cart).map((s) => s.origin));
  const ai = (state.plan.aiQuestions || []).filter((q) => !q.store || origins.has(q.store));
  return [...buildRuleQuestions(state), ...ai];
}

/** Record the user's choice. Only effects from a fixed list can change the plan. */
export function applyAnswer(state, question, optionId) {
  const opt = (question.options || []).find((o) => o.id === optionId);
  if (!opt) return false;
  // What the plan held before this question was first answered, so the answer
  // can be undone (Clear AI questions) without losing your earlier choice.
  let before = state.plan.answers[question.id];
  const e0 = opt.effect;
  const sameTarget = before && before.effect?.type === e0?.type && before.effect?.store === e0?.store;
  if (before && before.effect && !sameTarget) {
    // A different kind of change this time: first put back what the earlier answer changed.
    undoAnswers(state, [question.id]);
    before = undefined;
  }
  const current = e0?.type === 'ship_to' ? state.plan.shipTo[e0.store] : e0?.type === 'billing' ? state.plan.billing[e0.store] : e0?.type === 'combine' ? state.plan.combine : undefined;
  const prev = before && sameTarget && 'prev' in before ? before.prev : current ?? null;
  state.plan.answers[question.id] = {
    optionId,
    label: opt.label,
    question: question.text,
    store: question.store || '',
    source: question.source || 'rules',
    effect: opt.effect ? { ...opt.effect } : null,
    prev: prev ?? null,
    at: Date.now(),
  };
  const e = opt.effect;
  if (!e) return true;
  if (e.type === 'ship_to' && e.store) {
    if (e.value === '') delete state.plan.shipTo[e.store];
    else if (e.value === 'home' || (String(e.value).startsWith('fwd:') && state.forwarders.some((f) => `fwd:${f.id}` === e.value))) {
      state.plan.shipTo[e.store] = e.value;
    }
  } else if (e.type === 'billing' && e.store && (e.value === 'home' || e.value === 'self')) {
    state.plan.billing[e.store] = e.value;
  } else if (e.type === 'combine' && ['together', 'separate', 'later'].includes(e.value)) {
    state.plan.combine = e.value;
  }
  return true;
}

/** Where an order from `origin` should go: {kind, label, address} or null. */
export function destinationFor(state, origin) {
  const v = state.plan.shipTo[origin];
  if (v === 'home') return { kind: 'home', label: 'Your home', address: state.home };
  if (String(v || '').startsWith('fwd:')) {
    const f = state.forwarders.find((x) => `fwd:${x.id}` === v);
    if (f) return { kind: 'forwarder', label: forwarderShortLabel(f), address: f, forwarder: f };
  }
  return null;
}

export function billingFor(state, origin) {
  if (!isForwarded(state, origin)) return { mode: 'same', address: null };
  return state.plan.billing[origin] === 'home' ? { mode: 'home', address: state.home } : { mode: 'self', address: null };
}

/** Plain-language checklist for one store's checkout. */
export function checklistFor(state, origin) {
  const items = [];
  const dest = destinationFor(state, origin);
  if (dest) items.push({ level: 'ok', text: `Ship to ${dest.label}: ${addressLine(dest.address)}` });
  else items.push({ level: 'warn', text: 'Choose where this order ships (Plan tab, or the choice below).' });

  if (dest?.kind === 'forwarder') {
    const b = billingFor(state, origin);
    items.push({
      level: 'info',
      text: b.mode === 'home' ? 'Billing: Hopcart can fill your home address in the billing section.' : "Billing: you'll enter it yourself. Hopcart leaves billing boxes alone.",
    });
  }

  for (const a of Object.values(state.plan.answers)) {
    if (a.source === 'ai' && a.store === origin) items.push({ level: 'info', text: `AI question "${a.question}": you chose "${a.label}"` });
  }

  items.push({ level: 'info', text: 'Hopcart fills name, email, phone and address after you check each value.' });
  items.push({ level: 'you', text: 'You choose shipping, then pay with Google Pay or your card and place the order yourself.' });
  return items;
}

/**
 * What choosing an option changes, written by Hopcart (never by the AI), or ''
 * if it changes nothing.
 */
export function effectText(state, effect) {
  if (!effect) return '';
  const store = effect.store ? hostOf(effect.store) : '';
  if (effect.type === 'ship_to') {
    if (effect.value === '') return `Changes your plan: ${store}'s destination goes back to "not chosen"`;
    if (effect.value === 'home') return `Changes your plan: ship ${store}'s order to your home`;
    const f = state.forwarders.find((x) => `fwd:${x.id}` === effect.value);
    return f ? `Changes your plan: ship ${store}'s order to ${f.label}` : '';
  }
  if (effect.type === 'billing') return effect.value === 'home' ? `Changes your plan: offer your home address for ${store}'s billing` : `Changes your plan: you handle ${store}'s billing yourself`;
  if (effect.type === 'combine') return { together: 'Changes your plan: combine forwarded packages into one box', separate: 'Changes your plan: ship forwarded packages separately', later: 'Changes your plan: decide about combining later' }[effect.value] || '';
  return '';
}

/**
 * Undo the plan changes made by answering the given AI questions, where the
 * plan still holds what that answer set: your earlier choice comes back.
 * Returns how many were undone.
 */
export function undoAnswers(state, ids) {
  let undone = 0;
  const restore = (obj, key, prev) => {
    if (prev == null || prev === '') delete obj[key];
    else obj[key] = prev;
  };
  for (const id of ids) {
    const a = state.plan.answers[id];
    if (!a) continue;
    const e = a.effect;
    if (e?.type === 'ship_to' && e.store && state.plan.shipTo[e.store] === e.value) {
      const ok = a.prev === 'home' || (String(a.prev || '').startsWith('fwd:') && state.forwarders.some((f) => `fwd:${f.id}` === a.prev));
      restore(state.plan.shipTo, e.store, ok ? a.prev : null);
      undone += 1;
    } else if (e?.type === 'billing' && e.store && state.plan.billing[e.store] === e.value) {
      restore(state.plan.billing, e.store, a.prev === 'home' || a.prev === 'self' ? a.prev : null);
      undone += 1;
    } else if (e?.type === 'combine' && state.plan.combine === e.value) {
      state.plan.combine = ['together', 'separate', 'later'].includes(a.prev) ? a.prev : '';
      undone += 1;
    }
    delete state.plan.answers[id];
  }
  return undone;
}

/** Lines the user can copy into a forwarder's customs declaration. */
export function declarationLines(items) {
  return items.map((i) => `${i.title}${i.variant ? ` (${i.variant})` : ''}: ${formatMoney((Number(i.price) || 0) * (Number(i.qty) || 1), i.currency)}, qty ${i.qty || 1}`);
}
