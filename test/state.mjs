import { mergeDefaults } from '../extension/lib/store.js';

export function sampleState() {
  const s = mergeDefaults({});
  s.onboarded = true;
  s.profile = { firstName: 'Noa', lastName: 'Levi', email: 'noa.levi@example.com', phone: '+44 7700 900123' };
  s.home = { line1: '1 Sample Street', line2: '', city: 'Sampletown', region: 'Sample District', postal: '0000000', country: 'IL' };
  s.forwarders = [{ id: 'f1', label: 'ShipBridge', line1: '1200 Harbor Blvd', line2: 'Suite #NL4821', city: 'Long Beach', region: 'CA', postal: '90802', country: 'US' }];
  s.settings.country = 'IL';
  s.settings.dutyFreeLimit = 75;
  s.settings.dutyFreeCurrency = 'USD';
  s.cart = [
    { id: 'i1', origin: 'https://aurora-records.example', storeName: 'Aurora Records', title: 'Midnight Static Signed Vinyl (Cover 2)', variant: '', price: 33, currency: 'USD', qty: 1, status: 'active' },
    { id: 'i2', origin: 'https://aurora-records.example', storeName: 'Aurora Records', title: 'Static Logo Tee', variant: '', price: 38, currency: 'USD', qty: 1, status: 'active' },
  ];
  return s;
}
