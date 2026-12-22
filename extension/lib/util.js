// Small pure helpers shared by the side panel modules.

export function uid(prefix = 'id') {
  const a = new Uint32Array(2);
  crypto.getRandomValues(a);
  return `${prefix}_${a[0].toString(36)}${a[1].toString(36)}`;
}

/** "https://www.shop.com" -> "shop.com" */
export function hostOf(origin) {
  try {
    return new URL(origin).hostname.replace(/^www\./, '');
  } catch {
    return String(origin || '');
  }
}

/** Origin of an http(s) URL, or null for anything else (chrome://, file:, ...). */
export function originOf(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch {
    return null;
  }
}

/** Remove control characters, collapse whitespace, cut to n characters. */
export function clampStr(s, n) {
  const t = String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > n ? `${t.slice(0, Math.max(0, n - 1))}…` : t;
}

export function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

export function isCurrencyCode(c) {
  return /^[A-Z]{3}$/.test(String(c || ''));
}

export function formatMoney(amount, currency) {
  if (amount == null || !Number.isFinite(Number(amount))) return '—';
  const n = Number(amount);
  if (isCurrencyCode(currency)) {
    try {
      return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
    } catch {
      /* unknown code: fall through */
    }
  }
  return `${n.toFixed(2)}${currency ? ` ${currency}` : ''}`;
}

const SYMBOLS = [
  ['C$', 'CAD'],
  ['A$', 'AUD'],
  ['NZ$', 'NZD'],
  ['HK$', 'HKD'],
  ['US$', 'USD'],
  ['R$', 'BRL'],
  ['S$', 'SGD'],
  ['€', 'EUR'],
  ['£', 'GBP'],
  ['₪', 'ILS'],
  ['¥', 'JPY'],
  ['₩', 'KRW'],
  ['₹', 'INR'],
  ['$', 'USD'],
];

const KNOWN_CODES = new Set(['USD', 'EUR', 'GBP', 'ILS', 'CAD', 'AUD', 'JPY', 'NZD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'KRW', 'INR', 'HKD', 'SGD', 'MXN', 'BRL', 'CNY', 'TRY', 'AED', 'ZAR', 'CZK', 'HUF', 'RON', 'THB', 'TWD']);

/** Guess a currency code from text like "$33.00" or "33,00 €". */
export function currencyFromText(text) {
  const s = String(text || '');
  for (const m of s.matchAll(/\b([A-Z]{3})\b/g)) {
    if (KNOWN_CODES.has(m[1])) return m[1];
  }
  for (const [sym, cur] of SYMBOLS) if (s.includes(sym)) return cur;
  return '';
}

/**
 * Parse a price from text or number. Handles "1,234.56", "1.234,56",
 * "33", "$33.00", "33,00 €". Returns a number rounded to cents, or null.
 */
export function parsePrice(input) {
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 ? round2(input) : null;
  const s = String(input ?? '').replace(/\s/g, '');
  const m = s.match(/\d[\d.,]*/);
  if (!m) return null;
  let num = m[0].replace(/[.,]+$/, '');
  const lastComma = num.lastIndexOf(',');
  const lastDot = num.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    num = lastComma > lastDot ? num.replace(/\./g, '').replace(',', '.') : num.replace(/,/g, '');
  } else if (lastComma > -1) {
    const decimals = num.length - lastComma - 1;
    const commas = (num.match(/,/g) || []).length;
    num = commas === 1 && decimals !== 3 ? num.replace(',', '.') : num.replace(/,/g, '');
  } else if (lastDot > -1) {
    const decimals = num.length - lastDot - 1;
    const dots = (num.match(/\./g) || []).length;
    if (dots > 1 || decimals === 3) num = num.replace(/\./g, '');
  }
  const v = parseFloat(num);
  return Number.isFinite(v) ? round2(v) : null;
}

export function timeAgo(ts, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
