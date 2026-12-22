/*
 * Hopcart page helper for checkout forms.
 *
 * Injected only when you press a Hopcart button, only into the tab you're
 * looking at (top frame only), and only on sites you've allowed.
 *
 * What it can do:
 *   scan()  - read which contact/address boxes are on the page (no changes)
 *   fill()  - type the values YOU approved into those boxes, then outline them
 *
 * What it never does (and has no code for):
 *   - click anything, tick boxes, press keys, move focus, or submit forms
 *   - read or type into card, password, security-code or discount boxes
 *   - look inside frames (payment boxes usually live in secure frames)
 *   - send anything anywhere (no network code in this file)
 *
 * Some pages react by themselves when a box changes (for example a country
 * list that reloads the page). While filling, this helper watches for that:
 * if the page starts sending the form or leaving, it stops filling, blocks
 * the browser's form send when it can, and reports it. A page's own code can
 * still read and send what's in its boxes, as it can when you type.
 *
 * It runs in the browser's isolated "extension world": the page's own
 * scripts cannot call these functions or see this namespace.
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
  if (NS.formfillReady) return;
  NS.formfillReady = true;

  const KINDS = new Set(['email', 'phone', 'firstName', 'lastName', 'fullName', 'line1', 'line2', 'city', 'region', 'postal', 'country']);
  const SECTIONS = new Set(['shipping', 'billing', 'unknown']);
  const ALLOWED_INPUT_TYPES = new Set(['text', 'email', 'tel', 'search', 'number']);

  // Words that mean "payment, password or code". Matched on a normalized
  // description of the box (attributes + label). Any hit = never touched.
  const BLOCK_WORDS = /\b(cc|card|cards|cardholder|credit|debit|cvv|cvv2|cvc|csc|cid|security code|expiry|expiration|expire|expires|exp month|exp year|exp date|mm yy|mmyy|iban|swift|bic|routing|sort code|account number|account no|bank|password|passcode|passwd|pin(?! ?code)|otp|one time|verification code|auth code|authentication code|2fa|ssn|social security|tax id|vat number|vat id|national id|id number|passport|gift card|giftcard|coupon|promo|promotion|discount|voucher|redeem)\b/;
  // Same idea with spaces removed, for names like "cardnumber" or "ccexp".
  const BLOCK_SQUASHED = /(cardnumber|cardholder|nameoncard|creditcard|debitcard|ccnumber|ccname|ccexp|cccsc|cccvv|cvv|cvc|securitycode|expirydate|expirationdate|expdate|giftcard|discountcode|promocode|couponcode|vouchercode|password|passcode|onetimecode|verificationcode|routingnumber|accountnumber|sortcode)/;
  // Inline handlers that reload or send the page when a box changes.
  const RELOADS_RE = /submit|__doPostBack|location|navigate|href|reload/i;

  const AC_FIELD = {
    email: 'email',
    tel: 'phone',
    'tel-national': 'phone',
    'tel-local': 'phone',
    'given-name': 'firstName',
    'family-name': 'lastName',
    name: 'fullName',
    'address-line1': 'line1',
    'street-address': 'line1',
    'address-line2': 'line2',
    'address-level2': 'city',
    'address-level1': 'region',
    'postal-code': 'postal',
    country: 'country',
    'country-name': 'country',
  };
  const AC_MODIFIERS = new Set(['shipping', 'billing', 'home', 'work', 'mobile', 'fax', 'pager']);
  // Every autocomplete field name in the HTML standard. A known name Hopcart
  // doesn't fill (company, birthday, ...) means "not ours". Anything else is
  // junk some sites use to switch autofill off, so it's ignored.
  const KNOWN_AC = new Set(['name', 'honorific-prefix', 'given-name', 'additional-name', 'family-name', 'honorific-suffix', 'nickname', 'username', 'new-password', 'current-password', 'one-time-code', 'organization-title', 'organization', 'street-address', 'address-line1', 'address-line2', 'address-line3', 'address-level4', 'address-level3', 'address-level2', 'address-level1', 'country', 'country-name', 'postal-code', 'cc-name', 'cc-given-name', 'cc-additional-name', 'cc-family-name', 'cc-number', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-type', 'transaction-currency', 'transaction-amount', 'language', 'bday', 'bday-day', 'bday-month', 'bday-year', 'sex', 'url', 'photo', 'tel', 'tel-country-code', 'tel-national', 'tel-area-code', 'tel-local', 'tel-local-prefix', 'tel-local-suffix', 'tel-extension', 'email', 'impp']);

  const LAYOUT = (() => {
    const r = document.documentElement.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  })();

  let bannerHost = null; // the one element Hopcart adds to the page
  const marked = new Map(); // boxes Hopcart outlined -> their previous outline

  // ---------- reading the page ----------

  function norm(s) {
    return String(s || '')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Za-z])(\d)/g, '$1 $2')
      .replace(/(\d)([A-Za-z])/g, '$1 $2')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function clean(s, n = 120) {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  }

  /** Text of a label, without the text of any <select>/<option> inside it. */
  function ownText(node) {
    let out = '';
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) out += ` ${c.nodeValue}`;
        else if (c.nodeType === 1 && !/^(SELECT|OPTION|OPTGROUP|DATALIST|TEXTAREA|INPUT|BUTTON|SCRIPT|STYLE)$/.test(c.tagName)) walk(c);
      }
    };
    walk(node);
    return out.replace(/\s+/g, ' ').trim();
  }

  function labelText(el) {
    const parts = [];
    if (el.labels && el.labels.length) {
      for (const l of el.labels) parts.push(ownText(l));
    } else if (el.id) {
      for (const l of document.getElementsByTagName('label')) if (l.htmlFor === el.id) parts.push(ownText(l));
    }
    const lb = el.getAttribute('aria-labelledby');
    if (lb) {
      for (const id of lb.split(/\s+/)) {
        const n = id && document.getElementById(id);
        if (n) parts.push(ownText(n));
      }
    }
    return parts.join(' ').slice(0, 200);
  }

  function humanLabel(el) {
    return clean(labelText(el) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || el.id || '', 60);
  }

  function descriptor(el) {
    return norm(
      [
        el.getAttribute('autocomplete'),
        el.getAttribute('name'),
        el.id,
        labelText(el),
        el.getAttribute('placeholder'),
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.getAttribute('data-testid'),
        el.getAttribute('data-field'),
      ].join(' ')
    );
  }

  /** Parse the autocomplete attribute: {section, field, block}. */
  function acInfo(el) {
    const tokens = String(el.getAttribute('autocomplete') || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
    const info = { section: '', field: '', block: false };
    for (const t of tokens) {
      if (t === 'shipping' || t === 'billing') info.section = t;
      else if (t === 'webauthn') info.block = true;
      else if (t.startsWith('section-') || AC_MODIFIERS.has(t)) continue;
      else info.field = t;
    }
    if (/^(cc-|current-password|new-password|one-time-code)/.test(info.field)) info.block = true;
    if (info.field === 'on' || info.field === 'off') info.field = '';
    return info;
  }

  /** Not on the page for anyone: hidden, disabled, inert, or not rendered. */
  function hardHidden(el) {
    if (el.hidden || el.matches(':disabled') || el.closest('[inert]')) return true;
    if (el.tagName === 'INPUT' && String(el.getAttribute('type') || '').toLowerCase() === 'hidden') return true;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden) return true;
      const cs = getComputedStyle(n);
      if (cs.display === 'none') return true;
      if (n === el && (cs.visibility === 'hidden' || cs.visibility === 'collapse')) return true;
    }
    if (LAYOUT && el.getClientRects().length === 0) return true;
    return false;
  }

  function zeroScale(t) {
    if (!t || t === 'none') return false;
    const m = t.match(/^matrix\(([^)]+)\)$/);
    if (m) {
      const [a, b, c, d] = m[1].split(',').map(Number);
      return Math.abs(a * d - b * c) < 1e-3;
    }
    const m3 = t.match(/^matrix3d\(([^)]+)\)$/);
    if (m3) {
      const v = m3[1].split(',').map(Number);
      return Math.abs(v[0] * v[5] - v[1] * v[4]) < 1e-3;
    }
    return /scale\(\s*0(\.0+)?\s*[,)]/.test(t);
  }

  function alphaOf(color) {
    const c = String(color || '').trim();
    if (c === 'transparent') return 0;
    const m = c.match(/^rgba?\(([^)]*)\)$/);
    if (!m) return 1;
    const parts = m[1].split(/[\s,/]+/).filter(Boolean);
    return parts.length >= 4 ? parseFloat(parts[3]) : 1;
  }

  /** Text, background, border, outline and shadow all fully transparent. */
  function textInvisible(el) {
    const cs = getComputedStyle(el);
    const text = Math.min(alphaOf(cs.color), cs.webkitTextFillColor ? alphaOf(cs.webkitTextFillColor) : 1);
    const sides = [
      [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor],
      [cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor],
      [cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor],
      [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor],
    ];
    const borderSeen = sides.some(([w, st, c]) => parseFloat(w) > 0 && st !== 'none' && alphaOf(c) > 0.05);
    const outlineSeen = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && alphaOf(cs.outlineColor) > 0.05;
    const shadowSeen = cs.boxShadow && cs.boxShadow !== 'none';
    if (!(text < 0.05 && alphaOf(cs.backgroundColor) < 0.05 && !borderSeen && !outlineSeen && !shadowSeen)) return false;
    // A masked input keeps a visible typing cursor; a trap box has no reason to.
    if (cs.caretColor && cs.caretColor !== 'auto' && alphaOf(cs.caretColor) > 0.05) return false;
    // Masked inputs draw their text in an overlay inside a visible frame: the
    // frame (a nearby container with a border or shadow) shows the box is there.
    for (let n = el.parentElement, depth = 0; n && n !== document.body && depth < 3; n = n.parentElement, depth += 1) {
      const p = getComputedStyle(n);
      const frame = [p.borderTopWidth, p.borderBottomWidth, p.borderLeftWidth, p.borderRightWidth].some((w) => parseFloat(w) > 0) && alphaOf(p.borderTopColor) > 0.05;
      if (frame || (p.boxShadow && p.boxShadow !== 'none')) return false;
    }
    return true;
  }

  function lengthPx(token, ref) {
    const t = String(token || '').trim();
    if (t.endsWith('%')) return (parseFloat(t) / 100) * ref;
    const v = parseFloat(t);
    return /^-?[\d.]+(px)?$/.test(t) && Number.isFinite(v) ? v : NaN;
  }

  /** The rectangle a clip-path leaves visible on box b, or null if Hopcart can't tell. */
  function clipPathRect(cp, b) {
    const m = String(cp).match(/^(inset|circle|ellipse|polygon)\((.*)\)$/);
    if (!m) return null; // url(), path() and others: treated as hiding the box
    const kind = m[1];
    const args = m[2];
    if (kind === 'inset') {
      const parts = args.split(/\bround\b/)[0].trim().split(/\s+/);
      const [t, r = t, bo = t, l = r] = parts;
      const v = [lengthPx(t, b.height), lengthPx(r, b.width), lengthPx(bo, b.height), lengthPx(l, b.width)];
      if (v.some(Number.isNaN)) return null;
      return { x1: b.left + v[3], y1: b.top + v[0], x2: b.right - v[1], y2: b.bottom - v[2] };
    }
    if (kind === 'circle' || kind === 'ellipse') {
      const radii = args.split(/\bat\b/)[0].trim().split(/\s+/).filter(Boolean);
      const diag = Math.sqrt(b.width ** 2 + b.height ** 2) / Math.SQRT2;
      const rx = kind === 'circle' ? (radii[0] ? lengthPx(radii[0], diag) : Math.min(b.width, b.height) / 2) : radii[0] ? lengthPx(radii[0], b.width) : b.width / 2;
      const ry = kind === 'circle' ? rx : radii[1] ? lengthPx(radii[1], b.height) : b.height / 2;
      if (Number.isNaN(rx) || Number.isNaN(ry)) return null;
      const cx = b.left + b.width / 2;
      const cy = b.top + b.height / 2;
      return { x1: cx - rx, y1: cy - ry, x2: cx + rx, y2: cy + ry };
    }
    const pts = args.replace(/^\s*(nonzero|evenodd)\s*,/, '').split(',').map((p) => p.trim().split(/\s+/));
    const xs = [];
    const ys = [];
    for (const [px, py] of pts) {
      const x = lengthPx(px, b.width);
      const y = lengthPx(py, b.height);
      if (Number.isNaN(x) || Number.isNaN(y)) return null;
      xs.push(b.left + x);
      ys.push(b.top + y);
    }
    let twice = 0;
    for (let i = 0; i < xs.length; i += 1) {
      const j = (i + 1) % xs.length;
      twice += xs.at(i) * ys.at(j) - xs.at(j) * ys.at(i);
    }
    if (Math.abs(twice) / 2 < 4) return { x1: 0, y1: 0, x2: 0, y2: 0 };
    return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
  }

  /**
   * How much of the box a person could see, after the clip-paths and the
   * clipping containers around it. A container that scrolls counts its whole
   * scrollable area (you can scroll to what's inside it); the check stops
   * there and at fixed-position boxes. Returns {why, inScroller}.
   */
  function visiblePart(el) {
    const r = el.getBoundingClientRect();
    let x1 = r.left;
    let y1 = r.top;
    let x2 = r.right;
    let y2 = r.bottom;
    const area = () => Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    const cut = (c) => {
      x1 = Math.max(x1, c.x1);
      y1 = Math.max(y1, c.y1);
      x2 = Math.min(x2, c.x2);
      y2 = Math.min(y2, c.y2);
    };
    for (let n = el, depth = 0; n && n.nodeType === 1 && n !== document.documentElement && n !== document.body && depth < 40; n = n.parentElement, depth += 1) {
      const cs = getComputedStyle(n);
      const b = n === el ? r : n.getBoundingClientRect();
      if (cs.clipPath && cs.clipPath !== 'none') {
        cut(clipPathRect(cs.clipPath, b) || { x1: 0, y1: 0, x2: 0, y2: 0 });
        if (area() < 16) return { why: 'clipped', inScroller: false };
      }
      if (n !== el) {
        const ox = cs.overflowX;
        const oy = cs.overflowY;
        if (ox === 'hidden' || ox === 'clip') cut({ x1: b.left, y1: -Infinity, x2: b.right, y2: Infinity });
        if (oy === 'hidden' || oy === 'clip') cut({ x1: -Infinity, y1: b.top, x2: Infinity, y2: b.bottom });
        const sx = ox === 'auto' || ox === 'scroll';
        const sy = oy === 'auto' || oy === 'scroll';
        if (sx) cut({ x1: b.left - n.scrollLeft, y1: -Infinity, x2: b.left - n.scrollLeft + n.scrollWidth, y2: Infinity });
        if (sy) cut({ x1: -Infinity, y1: b.top - n.scrollTop, x2: Infinity, y2: b.top - n.scrollTop + n.scrollHeight });
        if (area() < 16) return { why: 'outside its visible area', inScroller: false };
        if (sx || sy) return { why: '', inScroller: true };
      }
      if (cs.position === 'fixed') break;
    }
    return { why: '', inScroller: false };
  }

  /**
   * Why a person couldn't see or reach a box that scripts can still find
   * (honeypots, off-screen boxes, invisible boxes). '' if they can.
   * Lists (<select>) are allowed through: many stores hide the real list
   * behind a nicer-looking picker that changes with it.
   */
  function softHidden(el) {
    if (el.tagName === 'SELECT') return '';
    if (el.getAttribute('tabindex') === '-1') return 'not reachable';
    for (let n = el, depth = 0; n && n.nodeType === 1 && depth < 25; n = n.parentElement, depth += 1) {
      if (n.getAttribute('aria-hidden') === 'true') return 'hidden from people';
      const cs = getComputedStyle(n);
      if (parseFloat(cs.opacity) < 0.05) return 'invisible';
      if (/opacity\(\s*0(\.0+)?%?\s*\)/.test(cs.filter || '')) return 'invisible';
      if (/^rect\(\s*0(px)?[\s,]+0(px)?[\s,]+0(px)?[\s,]+0(px)?\s*\)$/.test(cs.clip || '')) return 'clipped';
      if (/inset\(\s*(50|100)%/.test(cs.clipPath || '') || /circle\(\s*0(px)?[\s)]/.test(cs.clipPath || '')) return 'clipped';
      if (zeroScale(cs.transform)) return 'shrunk to nothing';
      if (LAYOUT && n !== el && /hidden|clip|scroll|auto/.test(`${cs.overflow} ${cs.overflowX} ${cs.overflowY}`)) {
        const r = n.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return 'in a collapsed area';
      }
    }
    if (textInvisible(el)) return 'invisible';
    if (!LAYOUT) return '';
    const r = el.getBoundingClientRect();
    if (r.width * r.height < 4) return 'too small to see';
    const part = visiblePart(el);
    if (part.why) return part.why;
    if (part.inScroller) return ''; // reachable by scrolling its container
    // Outside the part of the page you can scroll to. Right-to-left pages
    // scroll to the left, so their range starts below zero.
    const de = document.documentElement;
    const body = document.body;
    const rtl = getComputedStyle(de).direction === 'rtl' || (body && getComputedStyle(body).direction === 'rtl');
    const noSideScroll = /hidden|clip/.test(`${getComputedStyle(de).overflowX} ${body ? getComputedStyle(body).overflowX : ''}`);
    const docW = noSideScroll ? de.clientWidth : Math.max(de.scrollWidth, body ? body.scrollWidth : 0);
    const docH = Math.max(de.scrollHeight, body ? body.scrollHeight : 0);
    const minX = rtl ? de.clientWidth - docW : 0;
    const left = r.left + window.scrollX;
    const y = r.top + window.scrollY;
    if (left + r.width <= minX || left >= minX + docW || y + r.height <= 0 || y >= docH) return 'off the page';
    return '';
  }

  function guessKind(el, desc) {
    const type = String(el.getAttribute('type') || '').toLowerCase();
    const phoneish = /\b(phone|telephone|tel|mobile|cell|dial|calling)\b/.test(desc);
    if (phoneish && /\b(code|prefix|country|extension|ext)\b/.test(desc)) return null; // dialing-code pickers
    if (type === 'email' || /\be ?mail\b/.test(desc)) return 'email';
    if (type === 'tel' || /\b(phone|telephone|tel|mobile|cell|cellphone)\b/.test(desc)) return 'phone';
    if (/\bcountry\b/.test(desc)) return 'country';
    if (/\b(zip|zipcode|postal|postcode|post code|postalcode|plz|pin code|pincode)\b/.test(desc)) return 'postal';
    const m = String(el.getAttribute('name') || '').match(/^street\[(\d)\]$/i);
    if (m) return m[1] === '0' ? 'line1' : m[1] === '1' ? 'line2' : null;
    if (/\b(address|addr|street|line) 2\b|\b(apartment|apt|suite|unit|building|bldg|flat|floor)\b/.test(desc)) return 'line2';
    if (/\b(address|addr|street|line) 1\b|\b(street address|street|address|addr)\b/.test(desc) && !/\b(ip|web|website|url)\b/.test(desc)) return 'line1';
    if (/\b(city|town|suburb|locality|municipality)\b/.test(desc)) return 'city';
    if (/\b(state|province|region|county|prefecture|territory|zone)\b/.test(desc)) return 'region';
    if (/\b(first name|firstname|given name|fname|forename|first)\b/.test(desc)) return 'firstName';
    if (/\b(last name|lastname|family name|surname|lname|last)\b/.test(desc)) return 'lastName';
    if (/\b(full name|fullname|name)\b/.test(desc) && !/\b(company|business|organi[sz]ation|card|user name|username|nick name|nickname|display name|store|shop|file|middle|gift|recipient email)\b/.test(desc)) return 'fullName';
    return null;
  }

  /**
   * The heading or legend just before the box, in one of the containers that
   * hold it (a heading in a different section, or after the box, doesn't
   * count). With stopAt, only headings inside that element.
   */
  function headingNear(el, stopAt = null) {
    for (let n = el.parentElement, depth = 0; n && n !== document.documentElement && depth < 12; n = n.parentElement, depth += 1) {
      let last = null;
      for (const c of n.children) {
        if (c === el || c.contains(el)) break;
        if (/^(H[1-6]|LEGEND)$/.test(c.tagName)) last = c;
      }
      if (last) return last;
      if (n === stopAt) break;
    }
    return null;
  }

  /** Text of that heading (the checkout step). Digits don't count: countdowns tick. */
  function headingOf(el) {
    const h = headingNear(el);
    return h ? clean(String(h.textContent || '').replace(/\d+/g, '#'), 60) : '';
  }

  /** Does the box's form (or page) also have a street, city or postcode box? */
  function formHasAddressBoxes(el) {
    const scope = el.closest('form') || document;
    for (const other of scope.querySelectorAll('input, textarea')) {
      if (other === el) continue;
      const d = descriptor(other);
      if (/\b(street|address|addr|city|town|zip|postcode|postal)\b/.test(d) && !BLOCK_WORDS.test(d)) return true;
    }
    return false;
  }

  function sectionOf(el, desc, ac) {
    if (ac.section) return ac.section;
    if (/\bbilling\b/.test(desc)) return 'billing';
    if (/\b(shipping|delivery|ship to|deliver to)\b/.test(desc)) return 'shipping';
    let n = el.parentElement;
    for (let depth = 0; n && n !== document.body && depth < 12; depth += 1) {
      let head = '';
      for (const c of n.children) {
        if (/^(H[1-6]|LEGEND)$/.test(c.tagName)) {
          head = c.textContent || '';
          break;
        }
      }
      const s = norm([n.id, typeof n.className === 'string' ? n.className : '', n.getAttribute('aria-label'), n.getAttribute('data-section'), n.getAttribute('name'), head].join(' '));
      if (/\bbilling\b/.test(s)) return 'billing';
      if (/\b(shipping|delivery)\b/.test(s)) return 'shipping';
      n = n.parentElement;
    }
    return 'unknown';
  }

  /**
   * Decide what a form control is. Returns null (not ours), or
   * {blocked:true, reason, label} (never touched), or
   * {kind, section, label, reloads}.
   */
  function classify(el) {
    if (!el || el.nodeType !== 1) return null;
    const tag = el.tagName.toLowerCase();
    if (tag !== 'input' && tag !== 'select' && tag !== 'textarea') return null;
    if (bannerHost && bannerHost.contains(el)) return null;
    const type = tag === 'input' ? String(el.getAttribute('type') || 'text').toLowerCase() : tag;
    const label = humanLabel(el);
    if (type === 'password') return { blocked: true, reason: 'password', label };
    const ac = acInfo(el);
    if (ac.block) return { blocked: true, reason: ac.field.startsWith('cc-') ? 'payment' : 'sign-in', label };
    const desc = descriptor(el);
    // A box in a card or gift-card section is a payment box, whatever it's
    // called (a plain "Name" under "Card details" is the name on the card).
    // Only the box's own section counts: page titles outside its form don't.
    const ownForm = el.closest('form');
    const near = headingNear(el, ownForm);
    const step = near && (!ownForm || ownForm.contains(near)) ? norm(near.textContent) : '';
    if (/\b(card|cards|credit|debit|cardholder|giftcard)\b/.test(step) && !/\baddress\b/.test(step)) return { blocked: true, reason: 'payment', label };
    // "PIN code" is India's postal code, but only when it plainly is one:
    // labelled just "PIN code", marked as a postal code, or in a form with
    // other address boxes, and with no card, bank or message words nearby.
    let pinIsPostal = false;
    if (/\bpin ?code\b/.test(desc)) {
      const context = `${desc} ${step}`;
      const codeWords = /\b(card|bank|atm|debit|credit|gift|wallet|sms|text|otp|verification|verify|security|secret|login|account|upi|transaction|sent)\b/.test(context) || BLOCK_WORDS.test(step);
      pinIsPostal = !codeWords && (ac.field === 'postal-code' || /^\s*(pin ?code|pincode)\s*\*?\s*$/i.test(label) || formHasAddressBoxes(el));
      if (!pinIsPostal) return { blocked: true, reason: 'payment or code', label };
    }
    const blockDesc = pinIsPostal ? desc.replace(/\bpin\b/g, ' ') : desc;
    if (BLOCK_WORDS.test(blockDesc) || BLOCK_SQUASHED.test(blockDesc.replace(/ /g, ''))) return { blocked: true, reason: 'payment or code', label };
    if (tag === 'input' && !ALLOWED_INPUT_TYPES.has(type)) return null;
    let kind = ac.field ? AC_FIELD[ac.field] || null : null;
    if (ac.field && !kind && KNOWN_AC.has(ac.field)) return null; // a box type Hopcart doesn't fill (company, birthday, ...)
    if (!kind) kind = guessKind(el, desc);
    if (!kind) return null;
    if (tag === 'textarea' && kind !== 'line1') return null;
    if (tag === 'select' && kind !== 'country' && kind !== 'region') return null;
    if (type === 'number' && kind !== 'postal' && kind !== 'phone') return null;
    if (type === 'search' && kind !== 'line1') return null;
    const form = el.closest('form');
    const handlers = `${el.getAttribute('onchange') || ''} ${el.getAttribute('oninput') || ''} ${form ? form.getAttribute('onchange') || '' : ''}`;
    return { kind, section: sectionOf(el, desc, ac), label: label || kind, reloads: RELOADS_RE.test(handlers) };
  }

  function isControl(n) {
    return !!n && n.nodeType === 1 && /^(INPUT|SELECT|TEXTAREA)$/.test(n.tagName);
  }

  function cssPath(el) {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      const tag = n.tagName.toLowerCase();
      let i = 1;
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i += 1;
      parts.unshift(`${tag}:nth-of-type(${i})`);
      if (parts.length > 25) break;
    }
    return parts.join(' > ');
  }

  function withAutocomplete() {
    return Array.from(document.querySelectorAll('input[autocomplete], select[autocomplete], textarea[autocomplete]'));
  }

  function locatorFor(el) {
    const loc = { tag: el.tagName.toLowerCase() };
    const name = el.getAttribute('name');
    if (name) {
      loc.name = name;
      loc.nameIndex = Array.from(document.getElementsByName(name)).filter(isControl).indexOf(el);
    }
    const ac = el.getAttribute('autocomplete');
    if (ac) {
      loc.ac = ac;
      loc.acIndex = withAutocomplete()
        .filter((n) => n.getAttribute('autocomplete') === ac)
        .indexOf(el);
    }
    if (el.id) loc.id = el.id;
    loc.path = cssPath(el);
    return loc;
  }

  function resolve(loc) {
    if (!loc || typeof loc !== 'object') return null;
    const tagOk = (n) => isControl(n) && n.tagName.toLowerCase() === loc.tag;
    if (typeof loc.name === 'string' && loc.nameIndex >= 0) {
      const n = Array.from(document.getElementsByName(loc.name)).filter(isControl)[loc.nameIndex];
      if (tagOk(n)) return n;
    }
    if (typeof loc.ac === 'string' && loc.acIndex >= 0) {
      const n = withAutocomplete().filter((x) => x.getAttribute('autocomplete') === loc.ac)[loc.acIndex];
      if (tagOk(n)) return n;
    }
    if (typeof loc.id === 'string' && loc.id) {
      const n = document.getElementById(loc.id);
      if (tagOk(n)) return n;
    }
    if (typeof loc.path === 'string' && loc.path) {
      try {
        const n = document.querySelector(loc.path);
        if (tagOk(n)) return n;
      } catch {
        /* bad selector */
      }
    }
    return null;
  }

  function currentOf(el) {
    if (el.tagName === 'SELECT') {
      const o = el.options[el.selectedIndex];
      return { current: el.value, currentText: o ? clean(o.text, 80) : '' };
    }
    return { current: clean(el.value, 200), currentText: '' };
  }

  function formKeyOf(el) {
    const form = el.closest('form');
    return form ? `form${Array.from(document.forms).indexOf(form)}` : 'page';
  }

  /** Read-only look at the page. Changes nothing. */
  function scan() {
    const fields = [];
    const blocked = [];
    const seenBlocked = new Set();
    for (const el of document.querySelectorAll('input, select, textarea')) {
      if (hardHidden(el)) continue;
      const c = classify(el);
      if (!c) continue;
      if (c.blocked) {
        const k = `${c.reason}|${c.label}`;
        if (!seenBlocked.has(k)) {
          seenBlocked.add(k);
          blocked.push({ label: c.label || 'Unnamed box', reason: c.reason });
        }
        continue;
      }
      if (el.readOnly) continue;
      const f = { ref: locatorFor(el), kind: c.kind, section: c.section, label: c.label, heading: headingOf(el), tag: el.tagName.toLowerCase(), formKey: formKeyOf(el), ...currentOf(el) };
      const hid = softHidden(el);
      if (hid) f.hidden = hid;
      if (c.reloads) f.reloads = true;
      if (el.tagName === 'SELECT') {
        f.options = Array.from(el.options)
          .slice(0, 400)
          .map((o) => ({ value: o.value, text: clean(o.text, 80) }));
      }
      fields.push(f);
    }
    // A country or state list in a form with no other address boxes is a
    // site-wide picker (language/currency/region), not a checkout box.
    for (const f of fields) {
      if (f.tag === 'select' && (f.kind === 'country' || f.kind === 'region')) {
        const hasAddress = fields.some((g) => g !== f && g.formKey === f.formKey && (g.kind === 'line1' || g.kind === 'city' || g.kind === 'postal'));
        if (!hasAddress) f.switcher = true;
      }
    }
    let frameCount = 0;
    for (const fr of document.querySelectorAll('iframe')) if (!hardHidden(fr)) frameCount += 1;
    return { url: location.href, origin: location.origin, path: location.pathname, title: clean(document.title, 120), fields, blocked, frames: frameCount };
  }

  // ---------- typing approved values ----------

  /** The box type's own value setter: the same one real typing goes through. */
  function valueSetter(el) {
    if (el.tagName === 'SELECT') return Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    if (el.tagName === 'TEXTAREA') return Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    return Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  }

  function nativeSet(el, value) {
    const d = valueSetter(el);
    if (d && d.set) d.set.call(el, value);
    else el.value = value;
  }

  /** Tell the page the box changed, the way typing does. */
  function announce(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Put a value in a box. Returns '' if it stuck, or why it didn't. */
  function setValue(el, value) {
    if (el.tagName === 'SELECT') {
      if (!Array.from(el.options).some((o) => o.value === value)) return 'no matching choice in the list';
    } else {
      const type = String(el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'number' && !/^-?\d+(\.\d+)?$/.test(value)) return 'this box only takes numbers';
      if (type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(value)) return "that isn't an email address";
      if (el.maxLength > 0 && value.length > el.maxLength) return 'too long for this box';
    }
    const prev = el.value;
    nativeSet(el, value);
    announce(el);
    // Pages may reformat what's typed (spaces in a phone number, capitals in a
    // postcode). That's fine as long as the letters and digits are the same.
    const squash = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (el.value !== value && squash(el.value) !== squash(value)) {
      nativeSet(el, prev); // put back what was there
      announce(el);
      return "the box didn't accept it";
    }
    return '';
  }

  function markFilled(el, kind) {
    if (!marked.has(el)) marked.set(el, { outline: el.style.outline, offset: el.style.outlineOffset });
    el.style.outline = '2px solid #16a34a';
    el.style.outlineOffset = '2px';
    el.setAttribute('data-hopcart-filled', kind);
  }

  function removeBanner() {
    if (bannerHost) {
      bannerHost.remove();
      bannerHost = null;
    }
  }

  /** Remove Hopcart's outlines and note. Touches only what Hopcart added. */
  function clearMarks() {
    for (const [el, prev] of marked) {
      el.style.outline = prev.outline;
      el.style.outlineOffset = prev.offset;
      el.removeAttribute('data-hopcart-filled');
    }
    marked.clear();
    removeBanner();
    return true;
  }

  function showBanner(report) {
    removeBanner();
    const n = report.filled.length;
    const host = document.createElement('div');
    host.style.cssText = 'all: initial; position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; max-width: 340px;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .box { font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #f0fdf4;
             border: 1px solid #86efac; border-radius: 12px; padding: 12px 14px; box-shadow: 0 6px 24px rgba(15,23,42,.18); }
      .box.stop { background: #fff7ed; border-color: #fdba74; }
      .title { font-weight: 600; margin: 0 0 4px; }
      .body { margin: 0 0 8px; }
      .safe { margin: 0 0 10px; font-size: 13px; color: #166534; }
      .stop .safe { color: #9a3412; }
      button { font: inherit; font-size: 13px; border: 1px solid #16a34a; background: #fff; color: #166534; border-radius: 8px; padding: 4px 10px; cursor: pointer; }
    `;
    const box = document.createElement('div');
    box.className = report.stopped === 'submit' || report.stopped === 'user' ? 'box stop' : 'box';
    box.setAttribute('role', 'status');
    const t = document.createElement('p');
    t.className = 'title';
    const b = document.createElement('p');
    b.className = 'body';
    const s = document.createElement('p');
    s.className = 'safe';
    if (report.stopped === 'submit') {
      t.textContent = 'Hopcart stopped filling';
      b.textContent = `This page tried to send the form when the "${report.stoppedAt}" box changed. Hopcart stopped filling and blocked the browser's send.`;
      s.textContent = "The page's own code may already have reacted, so check the page before you continue.";
    } else if (report.stopped === 'user') {
      t.textContent = 'Hopcart stopped filling';
      b.textContent = "Something tried to send the form right after your click or key press. Hopcart stopped filling and blocked the browser's send.";
      s.textContent = "The page's own code may already have reacted. Check the boxes, then press the button yourself.";
    } else {
      t.textContent = `Hopcart filled ${n} box${n === 1 ? '' : 'es'}`;
      b.textContent =
        report.stopped === 'country'
          ? 'The country changed, so the page may show different boxes now. Go back to Hopcart to fill the rest.'
          : 'They have a green outline. Please check each one before you continue.';
      s.textContent = "Hopcart didn't click or submit anything. Some pages react by themselves when a box changes, so check the page.";
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Hide outlines';
    btn.addEventListener('click', clearMarks);
    box.append(t, b, s, btn);
    root.append(style, box);
    document.documentElement.append(host);
    bannerHost = host;
  }

  function wait(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function validFill(f) {
    return f && typeof f === 'object' && f.ref && typeof f.value === 'string' && f.value.length <= 300 && KINDS.has(f.kind) && SECTIONS.has(f.section) && typeof f.label === 'string' && (f.heading === undefined || typeof f.heading === 'string');
  }

  /**
   * Fill only the boxes listed in `fills` ([{ref, kind, section, label, value}]),
   * which the user approved in the side panel, on the page they were
   * approved for (`expect` = {origin, path}). Each box is checked again right
   * before typing; if it no longer looks like the same box, it's skipped.
   * Stops after a country change (the page often redraws its boxes) and if the
   * page tries to send the form or leave.
   */
  async function fill(fills, expect) {
    const report = { filled: [], skipped: [], stopped: '', stoppedAt: '' };
    if (!Array.isArray(fills)) return report;
    if (!expect || expect.origin !== location.origin || expect.path !== location.pathname) {
      report.stopped = 'moved';
      return report;
    }
    const list = fills.filter(validFill).slice(0, 60);
    const rank = (k) => (k === 'country' ? 0 : k === 'region' ? 2 : 1);
    list.sort((a, b) => rank(a.kind) - rank(b.kind));

    let reacted = '';
    let userAt = -1e9;
    // Your own click or key press on the page (the page can't fake these).
    const onUser = (e) => {
      if (e.isTrusted) userAt = performance.now();
    };
    const onSubmit = (e) => {
      // A send right after your own click is yours, not the page's. Either way
      // it's held back so a half-filled form isn't sent.
      reacted = reacted || (performance.now() - userAt < 1500 ? 'user' : 'submit');
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onLeave = () => {
      reacted = reacted || 'leave';
    };
    // On window, capture phase: runs before the form's own submit handlers.
    window.addEventListener('submit', onSubmit, true);
    window.addEventListener('beforeunload', onLeave, true);
    window.addEventListener('pagehide', onLeave, true);
    window.addEventListener('pointerdown', onUser, true);
    window.addEventListener('keydown', onUser, true);
    try {
      for (const f of list) {
        const el = resolve(f.ref);
        if (!el) {
          report.skipped.push({ kind: f.kind, reason: 'not on the page any more' });
          continue;
        }
        const c = classify(el);
        if (!c || c.blocked || c.kind !== f.kind || c.section !== f.section || norm(c.label) !== norm(f.label) || (typeof f.heading === 'string' && headingOf(el) !== f.heading)) {
          report.skipped.push({ kind: f.kind, reason: 'the box changed, so Hopcart left it alone' });
          continue;
        }
        if (c.reloads) {
          report.skipped.push({ kind: f.kind, reason: 'this list reloads the page, so choose it yourself' });
          continue;
        }
        if (hardHidden(el) || el.readOnly || softHidden(el)) {
          report.skipped.push({ kind: f.kind, reason: 'not visible, or locked' });
          continue;
        }
        const problem = setValue(el, f.value);
        if (problem) {
          report.skipped.push({ kind: f.kind, reason: problem });
          continue;
        }
        markFilled(el, f.kind);
        report.filled.push({ kind: f.kind, label: c.label });
        await wait(40); // give the page a moment to react before the next box
        if (reacted) {
          report.stopped = reacted;
          report.stoppedAt = c.label;
          break;
        }
        if (f.kind === 'country') {
          report.stopped = 'country';
          report.stoppedAt = c.label;
          break;
        }
      }
      if (!reacted && report.filled.length) {
        await wait(300); // late reactions to the last box
        if (reacted) {
          report.stopped = reacted;
          report.stoppedAt = report.filled[report.filled.length - 1].label;
        }
      }
    } finally {
      window.removeEventListener('submit', onSubmit, true);
      window.removeEventListener('beforeunload', onLeave, true);
      window.removeEventListener('pagehide', onLeave, true);
      window.removeEventListener('pointerdown', onUser, true);
      window.removeEventListener('keydown', onUser, true);
    }
    if (report.filled.length || report.stopped === 'submit' || report.stopped === 'user') showBanner(report);
    return report;
  }

  NS.scan = scan;
  NS.fill = fill;
  NS.clearMarks = clearMarks;
  NS.classify = classify; // used by tests
  NS.hasBanner = () => !!bannerHost; // used by tests
})();
