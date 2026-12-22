// Country and region data used for settings pickers and for matching
// <select> options on checkout pages. Pure data + pure functions.

const COUNTRY_DATA = `AD:Andorra|AE:United Arab Emirates|AF:Afghanistan|AG:Antigua and Barbuda|AI:Anguilla|AL:Albania|AM:Armenia|AO:Angola|AQ:Antarctica|AR:Argentina|AS:American Samoa|AT:Austria|AU:Australia|AW:Aruba|AX:Åland Islands|AZ:Azerbaijan|BA:Bosnia and Herzegovina|BB:Barbados|BD:Bangladesh|BE:Belgium|BF:Burkina Faso|BG:Bulgaria|BH:Bahrain|BI:Burundi|BJ:Benin|BL:Saint Barthélemy|BM:Bermuda|BN:Brunei|BO:Bolivia|BQ:Caribbean Netherlands|BR:Brazil|BS:Bahamas|BT:Bhutan|BV:Bouvet Island|BW:Botswana|BY:Belarus|BZ:Belize|CA:Canada|CC:Cocos (Keeling) Islands|CD:Congo (DRC)|CF:Central African Republic|CG:Congo (Republic)|CH:Switzerland|CI:Côte d'Ivoire|CK:Cook Islands|CL:Chile|CM:Cameroon|CN:China|CO:Colombia|CR:Costa Rica|CU:Cuba|CV:Cape Verde|CW:Curaçao|CX:Christmas Island|CY:Cyprus|CZ:Czechia|DE:Germany|DJ:Djibouti|DK:Denmark|DM:Dominica|DO:Dominican Republic|DZ:Algeria|EC:Ecuador|EE:Estonia|EG:Egypt|EH:Western Sahara|ER:Eritrea|ES:Spain|ET:Ethiopia|FI:Finland|FJ:Fiji|FK:Falkland Islands|FM:Micronesia|FO:Faroe Islands|FR:France|GA:Gabon|GB:United Kingdom|GD:Grenada|GE:Georgia|GF:French Guiana|GG:Guernsey|GH:Ghana|GI:Gibraltar|GL:Greenland|GM:Gambia|GN:Guinea|GP:Guadeloupe|GQ:Equatorial Guinea|GR:Greece|GS:South Georgia and the South Sandwich Islands|GT:Guatemala|GU:Guam|GW:Guinea-Bissau|GY:Guyana|HK:Hong Kong|HM:Heard Island and McDonald Islands|HN:Honduras|HR:Croatia|HT:Haiti|HU:Hungary|ID:Indonesia|IE:Ireland|IL:Israel|IM:Isle of Man|IN:India|IO:British Indian Ocean Territory|IQ:Iraq|IR:Iran|IS:Iceland|IT:Italy|JE:Jersey|JM:Jamaica|JO:Jordan|JP:Japan|KE:Kenya|KG:Kyrgyzstan|KH:Cambodia|KI:Kiribati|KM:Comoros|KN:Saint Kitts and Nevis|KP:North Korea|KR:South Korea|KW:Kuwait|KY:Cayman Islands|KZ:Kazakhstan|LA:Laos|LB:Lebanon|LC:Saint Lucia|LI:Liechtenstein|LK:Sri Lanka|LR:Liberia|LS:Lesotho|LT:Lithuania|LU:Luxembourg|LV:Latvia|LY:Libya|MA:Morocco|MC:Monaco|MD:Moldova|ME:Montenegro|MF:Saint Martin|MG:Madagascar|MH:Marshall Islands|MK:North Macedonia|ML:Mali|MM:Myanmar|MN:Mongolia|MO:Macao|MP:Northern Mariana Islands|MQ:Martinique|MR:Mauritania|MS:Montserrat|MT:Malta|MU:Mauritius|MV:Maldives|MW:Malawi|MX:Mexico|MY:Malaysia|MZ:Mozambique|NA:Namibia|NC:New Caledonia|NE:Niger|NF:Norfolk Island|NG:Nigeria|NI:Nicaragua|NL:Netherlands|NO:Norway|NP:Nepal|NR:Nauru|NU:Niue|NZ:New Zealand|OM:Oman|PA:Panama|PE:Peru|PF:French Polynesia|PG:Papua New Guinea|PH:Philippines|PK:Pakistan|PL:Poland|PM:Saint Pierre and Miquelon|PN:Pitcairn Islands|PR:Puerto Rico|PS:Palestine|PT:Portugal|PW:Palau|PY:Paraguay|QA:Qatar|RE:Réunion|RO:Romania|RS:Serbia|RU:Russia|RW:Rwanda|SA:Saudi Arabia|SB:Solomon Islands|SC:Seychelles|SD:Sudan|SE:Sweden|SG:Singapore|SH:Saint Helena|SI:Slovenia|SJ:Svalbard and Jan Mayen|SK:Slovakia|SL:Sierra Leone|SM:San Marino|SN:Senegal|SO:Somalia|SR:Suriname|SS:South Sudan|ST:São Tomé and Príncipe|SV:El Salvador|SX:Sint Maarten|SY:Syria|SZ:Eswatini|TC:Turks and Caicos Islands|TD:Chad|TF:French Southern Territories|TG:Togo|TH:Thailand|TJ:Tajikistan|TK:Tokelau|TL:Timor-Leste|TM:Turkmenistan|TN:Tunisia|TO:Tonga|TR:Türkiye|TT:Trinidad and Tobago|TV:Tuvalu|TW:Taiwan|TZ:Tanzania|UA:Ukraine|UG:Uganda|UM:U.S. Outlying Islands|US:United States|UY:Uruguay|UZ:Uzbekistan|VA:Vatican City|VC:Saint Vincent and the Grenadines|VE:Venezuela|VG:British Virgin Islands|VI:U.S. Virgin Islands|VN:Vietnam|VU:Vanuatu|WF:Wallis and Futuna|WS:Samoa|XK:Kosovo|YE:Yemen|YT:Mayotte|ZA:South Africa|ZM:Zambia|ZW:Zimbabwe`;

const COUNTRY_ALIASES = {
  US: ['United States of America', 'USA', 'U.S.A.', 'U.S.', 'America'],
  GB: ['UK', 'U.K.', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland', 'United Kingdom of Great Britain and Northern Ireland'],
  KR: ['Korea', 'Republic of Korea', 'Korea, Republic of', 'Korea (South)'],
  KP: ["Democratic People's Republic of Korea", 'Korea (North)'],
  RU: ['Russian Federation'],
  IR: ['Iran, Islamic Republic of'],
  TR: ['Turkey'],
  CZ: ['Czech Republic'],
  MK: ['Macedonia'],
  SZ: ['Swaziland'],
  CI: ['Ivory Coast', "Cote d'Ivoire"],
  CV: ['Cabo Verde'],
  VN: ['Viet Nam'],
  LA: ["Lao People's Democratic Republic"],
  SY: ['Syrian Arab Republic'],
  BO: ['Bolivia, Plurinational State of'],
  VE: ['Venezuela, Bolivarian Republic of'],
  TZ: ['Tanzania, United Republic of'],
  MD: ['Moldova, Republic of'],
  PS: ['Palestine, State of', 'Palestinian Territories'],
  FM: ['Micronesia, Federated States of'],
  CD: ['Democratic Republic of the Congo', 'Congo - Kinshasa'],
  CG: ['Republic of the Congo', 'Congo - Brazzaville', 'Congo'],
  HK: ['Hong Kong SAR China', 'Hong Kong SAR'],
  MO: ['Macau', 'Macao SAR China'],
  MM: ['Burma'],
  NL: ['The Netherlands', 'Holland'],
  VA: ['Holy See'],
  BN: ['Brunei Darussalam'],
  TL: ['East Timor'],
  AX: ['Aland Islands'],
  RE: ['Reunion'],
  CW: ['Curacao'],
  ST: ['Sao Tome and Principe'],
  BL: ['Saint Barthelemy'],
  AE: ['UAE'],
};

const US_STATES = `AL:Alabama|AK:Alaska|AZ:Arizona|AR:Arkansas|CA:California|CO:Colorado|CT:Connecticut|DE:Delaware|DC:District of Columbia|FL:Florida|GA:Georgia|HI:Hawaii|ID:Idaho|IL:Illinois|IN:Indiana|IA:Iowa|KS:Kansas|KY:Kentucky|LA:Louisiana|ME:Maine|MD:Maryland|MA:Massachusetts|MI:Michigan|MN:Minnesota|MS:Mississippi|MO:Missouri|MT:Montana|NE:Nebraska|NV:Nevada|NH:New Hampshire|NJ:New Jersey|NM:New Mexico|NY:New York|NC:North Carolina|ND:North Dakota|OH:Ohio|OK:Oklahoma|OR:Oregon|PA:Pennsylvania|RI:Rhode Island|SC:South Carolina|SD:South Dakota|TN:Tennessee|TX:Texas|UT:Utah|VT:Vermont|VA:Virginia|WA:Washington|WV:West Virginia|WI:Wisconsin|WY:Wyoming|PR:Puerto Rico|GU:Guam|VI:U.S. Virgin Islands|AS:American Samoa|MP:Northern Mariana Islands|AA:Armed Forces Americas|AE:Armed Forces Europe|AP:Armed Forces Pacific`;

const CA_PROVINCES = `AB:Alberta|BC:British Columbia|MB:Manitoba|NB:New Brunswick|NL:Newfoundland and Labrador|NS:Nova Scotia|NT:Northwest Territories|NU:Nunavut|ON:Ontario|PE:Prince Edward Island|QC:Quebec|SK:Saskatchewan|YT:Yukon`;

function parseTable(s) {
  return s.split('|').map((pair) => {
    const i = pair.indexOf(':');
    return { code: pair.slice(0, i), name: pair.slice(i + 1) };
  });
}

export const COUNTRIES = parseTable(COUNTRY_DATA).sort((a, b) => a.name.localeCompare(b.name));
const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c.name]));
const REGIONS = { US: parseTable(US_STATES), CA: parseTable(CA_PROVINCES) };

/** Lowercase, strip accents and punctuation, collapse spaces. */
export function normName(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function countryName(code) {
  return BY_CODE.get(String(code || '').toUpperCase()) || '';
}

/** All names a country can appear as on a page (normalized). */
function countryNames(code) {
  const c = String(code || '').toUpperCase();
  const names = [countryName(c), ...(COUNTRY_ALIASES[c] || [])].filter(Boolean);
  return new Set(names.map(normName));
}

/** Turn a typed country ("Israel", "il", "U.S.A.") into an ISO code, or ''. */
export function toCountryCode(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return '';
  if (/^[A-Za-z]{2}$/.test(raw) && BY_CODE.has(raw.toUpperCase())) return raw.toUpperCase();
  const n = normName(raw);
  for (const c of COUNTRIES) {
    if (countryNames(c.code).has(n)) return c.code;
  }
  return '';
}

/**
 * Pick the <option> value that means `code` in a country <select>.
 * options: [{value, text}]. Returns the option's value, or null.
 */
export function matchCountryOption(options, code) {
  const c = String(code || '').toUpperCase();
  if (!c || !Array.isArray(options)) return null;
  const names = countryNames(c);
  // 1) value is the ISO code (most stores: "US", "IL")
  for (const o of options) if (String(o.value).trim().toUpperCase() === c) return o.value;
  // 2) visible text is the country's name
  for (const o of options) if (names.has(normName(o.text))) return o.value;
  // 3) value is the country's name
  for (const o of options) if (names.has(normName(o.value))) return o.value;
  return null;
}

/** Possible spellings for a region, given the address's country. */
function regionNames(region, countryCode) {
  const r = String(region || '').trim();
  const set = new Set();
  if (!r) return set;
  set.add(normName(r));
  const list = REGIONS[String(countryCode || '').toUpperCase()];
  if (list) {
    for (const item of list) {
      if (normName(item.code) === normName(r) || normName(item.name) === normName(r)) {
        set.add(normName(item.code));
        set.add(normName(item.name));
      }
    }
  }
  return set;
}

/** Pick the <option> value for a state/province select, or null. */
export function matchRegionOption(options, region, countryCode) {
  if (!Array.isArray(options)) return null;
  const names = regionNames(region, countryCode);
  if (!names.size) return null;
  for (const o of options) if (names.has(normName(o.value))) return o.value;
  for (const o of options) if (names.has(normName(o.text))) return o.value;
  // e.g. "US-CA" style values
  for (const o of options) {
    const tail = String(o.value).split(/[-_]/).pop();
    if (tail && names.has(normName(tail))) return o.value;
  }
  return null;
}

/** Generic option match by visible text or value. */
export function matchOption(options, wanted) {
  if (!Array.isArray(options)) return null;
  const n = normName(wanted);
  if (!n) return null;
  for (const o of options) if (normName(o.value) === n) return o.value;
  for (const o of options) if (normName(o.text) === n) return o.value;
  return null;
}

/** Region name for display ("CA" -> "California" for US). */
export function regionDisplay(region, countryCode) {
  const list = REGIONS[String(countryCode || '').toUpperCase()];
  const r = String(region || '').trim();
  if (list) {
    const hit = list.find((x) => x.code.toUpperCase() === r.toUpperCase());
    if (hit) return hit.name;
  }
  return r;
}
