// Decides what to type into each checkout field the page scan found.
// Runs in the side panel. Produces rows the user reviews and ticks before
// anything is filled. Never produces values for payment or password fields:
// the page scan doesn't even report those as fillable.

import { countryName, matchCountryOption, matchOption, matchRegionOption, normName, regionDisplay } from './countries.js';

export const KIND_LABELS = {
  email: 'Email',
  phone: 'Phone',
  firstName: 'First name',
  lastName: 'Last name',
  fullName: 'Full name',
  line1: 'Address',
  line2: 'Apartment / suite',
  city: 'City',
  region: 'State / province',
  postal: 'ZIP / postal code',
  country: 'Country',
};

export const SECTION_LABELS = { shipping: 'Shipping', billing: 'Billing', unknown: 'Contact & address' };

function rawValue(kind, profile, addr) {
  switch (kind) {
    case 'email':
      return profile.email || '';
    case 'phone':
      return profile.phone || '';
    case 'firstName':
      return profile.firstName || '';
    case 'lastName':
      return profile.lastName || '';
    case 'fullName':
      return [profile.firstName, profile.lastName].filter((x) => String(x || '').trim()).join(' ');
    case 'line1':
      return addr?.line1 || '';
    case 'line2':
      return addr?.line2 || '';
    case 'city':
      return addr?.city || '';
    case 'region':
      return addr?.region || '';
    case 'postal':
      return addr?.postal || '';
    case 'country':
      return addr?.country || '';
    default:
      return '';
  }
}

const ADDRESS_KINDS = new Set(['line1', 'line2', 'city', 'region', 'postal', 'country']);

/**
 * scan: result of the page scan ({fields:[{ref,kind,section,label,current,currentText,tag,options,hidden,reloads,switcher}]})
 * ctx: { profile, destination:{kind,label,address}|null, billing:{mode:'same'|'home'|'self', address} }
 * Returns rows: {i, ref, kind, section, label, current, display, setValue, status, checked, note}
 *   status: new | replace (fillable) · same | nomatch | empty | left | hidden | reloads | switcher (not filled)
 */
export function proposeFills(scan, ctx) {
  const { profile, destination, billing } = ctx;
  const fields = Array.isArray(scan?.fields) ? scan.fields : [];
  // Only a second line Hopcart can actually fill counts. A hidden or locked one
  // (often a bot trap) must not swallow the suite number.
  const line2Sections = new Set(fields.filter((f) => f.kind === 'line2' && !f.hidden && !f.reloads && !f.switcher).map((f) => f.section));

  return fields.map((f, i) => {
    const row = {
      i,
      ref: f.ref,
      kind: f.kind,
      section: f.section,
      label: f.label || KIND_LABELS[f.kind] || f.kind,
      heading: typeof f.heading === 'string' ? f.heading : '',
      tag: f.tag,
      current: f.tag === 'select' ? f.currentText || f.current || '' : f.current || '',
      display: '',
      setValue: '',
      status: 'empty',
      checked: false,
      note: '',
    };

    if (f.hidden) {
      row.status = 'hidden';
      row.note = `Not visible on the page (${f.hidden}), so Hopcart won't fill it.`;
      return row;
    }
    if (f.reloads) {
      row.status = 'reloads';
      row.note = 'Changing this list reloads the page, so choose it yourself.';
      return row;
    }
    if (f.switcher) {
      row.status = 'switcher';
      row.note = "This looks like the site's own country or region picker, not part of the address.";
      return row;
    }

    let addr = destination?.address || null;
    if (f.section === 'billing') {
      if (billing?.mode === 'self') {
        row.status = 'left';
        row.note = "Billing: you chose to handle this yourself.";
        return row;
      }
      if (billing?.mode === 'home') addr = billing.address;
    }

    let value = rawValue(f.kind, profile || {}, addr);
    if (f.kind === 'line1' && addr?.line2 && !line2Sections.has(f.section) && !line2Sections.has('unknown')) {
      value = [addr.line1, addr.line2].filter(Boolean).join(', ');
      row.note = 'This page has no second address line, so the suite / apartment is added here.';
    }
    if (!String(value).trim()) {
      row.status = 'empty';
      row.note = row.note || 'Nothing saved for this in Settings.';
      return row;
    }

    if (f.tag === 'select') {
      let opt = null;
      if (f.kind === 'country') opt = matchCountryOption(f.options, value);
      else if (f.kind === 'region') opt = matchRegionOption(f.options, value, addr?.country);
      else opt = matchOption(f.options, value);
      row.display = f.kind === 'country' ? countryName(value) || value : f.kind === 'region' ? regionDisplay(value, addr?.country) : value;
      if (opt == null) {
        row.status = 'nomatch';
        row.note = "This list has no matching choice. Pick it yourself on the page.";
        return row;
      }
      row.setValue = opt;
      if (String(f.current) === String(opt)) row.status = 'same';
      else if (!String(f.current || '').trim() || /^(select|choose|--|please)/i.test(String(f.currentText || '').trim())) row.status = 'new';
      else row.status = 'replace';
    } else {
      const text = f.kind === 'country' ? countryName(value) || value : String(value);
      row.display = f.kind === 'region' ? regionDisplay(text, addr?.country) : text;
      row.setValue = f.kind === 'region' ? row.display : text;
      const cur = normName(f.current);
      if (!cur) row.status = 'new';
      else if (cur === normName(row.setValue)) row.status = 'same';
      else row.status = 'replace';
    }
    row.checked = row.status === 'new';
    // On forwarder orders the billing address may differ, so an address box
    // whose section can't be told stays unticked until the user ticks it.
    if (f.section === 'unknown' && destination?.kind === 'forwarder' && ADDRESS_KINDS.has(f.kind)) {
      row.checked = false;
      row.note = [row.note, "Hopcart can't tell if this is the shipping or the billing address. Tick it only if it's where the package should go."].filter(Boolean).join(' ');
    }
    return row;
  });
}

/** Identity of a box as the user saw it in the preview. */
export function rowKey(r) {
  const ref = r.ref || {};
  return JSON.stringify([ref.tag, ref.name, ref.nameIndex, ref.ac, ref.acIndex, ref.id, ref.path, r.kind, r.section, r.label, r.heading || '']);
}

/**
 * True if every row the user ticked is still on the page, unchanged, with the
 * same value to type. Used right before filling, on a fresh read of the page.
 */
export function approvedStillMatch(before, checkedIds, after) {
  const now = new Map(after.map((r) => [rowKey(r), r]));
  for (const r of before) {
    if (!checkedIds.has(r.i) || !(r.status === 'new' || r.status === 'replace')) continue;
    const n = now.get(rowKey(r));
    if (!n || !(n.status === 'new' || n.status === 'replace') || n.setValue !== r.setValue) return false;
  }
  return true;
}

/** The exact instructions sent to the page for the rows the user ticked. */
export function fillsFromRows(rows, checkedIds) {
  return rows
    .filter((r) => checkedIds.has(r.i) && (r.status === 'new' || r.status === 'replace') && r.setValue !== '')
    .map((r) => ({ ref: r.ref, kind: r.kind, section: r.section, label: r.label, heading: r.heading || '', value: String(r.setValue), tag: r.tag }));
}
