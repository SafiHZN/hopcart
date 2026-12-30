// Writes extension/lib/forwarder-facts.js from a researched JSON file:
//   node tools/import-forwarders.mjs path/to/forwarders.json
// The JSON holds { routes: { FROM: { TO: { checkedOn, forwarders: [...] } } } },
// every number read on the forwarder's own site, and null where it isn't
// published. Include every route: the file is replaced, not added to.

import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../extension/lib/forwarder-facts.js');
const { routes } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

// The panel shows addresses as text, so they're kept without "https://".
const plain = (u) => String(u).replace(/^https:\/\//, '').replace(/\/$/, '');
const money = (v) => (v ? { amount: v.amount, currency: v.currency, ...(v.note ? { note: v.note } : {}) } : null);

function cheapestPerWeight(rates) {
  const by = new Map();
  for (const r of rates) if (!by.has(r.maxKg) || r.amount < by.get(r.maxKg).amount) by.set(r.maxKg, r);
  return [...by.values()].sort((a, b) => a.maxKg - b.maxKg).map(({ maxKg, amount, currency, service, days }) => ({ maxKg, amount, currency, service, days }));
}

const facts = {};
for (const [from, tos] of Object.entries(routes)) {
  for (const [to, route] of Object.entries(tos)) {
    facts[`${from}>${to}`] = {
      checkedOn: route.checkedOn,
      forwarders: route.forwarders.filter((f) => f.shipsTo !== false).map((f) => ({
        id: f.id,
        name: f.name,
        site: plain(f.site),
        addressIn: f.addressIn,
        signupFee: money(f.signupFee),
        plans: f.plans.map((p) => ({
          name: p.name,
          monthlyFee: money(p.monthlyFee),
          perPackageFee: money(p.perPackageFee),
          combines: p.combines,
          combineFee: money(p.combineFee),
          combineBaseFee: money(p.combineBaseFee),
          freeStorageDays: p.freeStorageDays,
          storageNote: p.storageNote || '',
        })),
        rates: cheapestPerWeight(f.rates),
        rateNote: f.rateNote || '',
        limits: f.limits || '',
        unconfirmed: f.unconfirmed || [],
        sources: f.sources.map((s) => ({ what: s.what, url: plain(s.url) })),
      })),
    };
  }
}

fs.writeFileSync(OUT, `// Made by tools/import-forwarders.mjs. Don't edit by hand.
//
// What Hopcart knows about package forwarders, by route ("store country>your
// country"). Every number was read on the forwarder's own site on \`checkedOn\`;
// null means it isn't published there. Prices change, so the panel shows the
// date and the sources. Nobody pays to be listed. \`rates\` keeps the cheapest
// published service for each weight. Web addresses are text to copy, not links.

export const FACTS = ${JSON.stringify(facts, null, 2)};
`);
console.log(`Wrote ${Object.keys(facts).join(', ')} to ${path.relative(process.cwd(), OUT)}`);
