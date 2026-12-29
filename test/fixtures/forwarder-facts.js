// Made-up forwarders for tests. None of these companies or prices are real.
const usd = (amount, note) => ({ amount, currency: 'USD', ...(note ? { note } : {}) });
const plan = (p) => ({ name: 'Free', monthlyFee: usd(0), perPackageFee: usd(0), combines: true, combineFee: usd(4, 'per package combined'), combineBaseFee: null, freeStorageDays: 10, storageNote: '', ...p });
const fwd = (id, name, plans, extra = {}) => ({ id, name, site: `${id}.example`, addressIn: 'Testland', signupFee: usd(0), plans, rates: [], rateNote: '', limits: '', unconfirmed: [], sources: [{ what: 'fees', url: `${id}.example/fees` }], ...extra });

export const FACTS = {
  'US>IL': {
    checkedOn: '2026-01-02',
    forwarders: [
      // Can't combine on its free plan; cheap for one package.
      fwd('fakefly', 'FakeFly', [plan({ combines: false, combineFee: null }), plan({ name: 'Plus', monthlyFee: usd(20), combineFee: usd(0) })]),
      // Doesn't publish its package fee, but is the only one with a shipping price.
      fwd('mocksend', 'MockSend', [plan({ perPackageFee: null, combineFee: usd(0) })], { rates: [{ maxKg: 1, amount: 9, currency: 'USD', service: 'Test Post', days: '5-9' }] }),
      fwd('testbox', 'TestBox', [plan({ perPackageFee: usd(1, 'per package'), freeStorageDays: 30 })], { unconfirmed: ['Shipping price to Israel.'] }),
    ],
  },
};
