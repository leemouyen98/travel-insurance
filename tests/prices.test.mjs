// Price checks for travel.henrylee.cc. Run after any change, before a push: npm test
// The prices expected here are typed from Tokio Marine's brochure (public/assets/Explorer.pdf, pages 4 to 6), not from the site.
// If Tokio Marine changes its prices, change these tables first; the checks then list every place to update.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PLANS = ['basic', 'essential', 'deluxe'], WHO = ['adult', 'senior', 'family'];
// Rows as in the brochure: 1-5 days, 6-10, 11-18, 19-31, each additional week, annual. Columns: Basic, Essential, Deluxe
const BROCHURE = {
  1: {
    adult:  [[47, 58, 86], [68, 84, 130], [110, 135, 187], [144, 179, 238], [34, 44, 58], [365, 455, 627]],
    senior: [[128, 161, 185], [192, 237, 277], [300, 368, 412], [395, 483, 531], [95, 115, 127], [1031, 1264, 1408]],
    family: [[120, 149, 219], [173, 216, 331], [278, 343, 476], [365, 455, 605], [85, 111, 148], [924, 1114, 1550]],
  },
  2: {
    adult:  [[71, 83, 121], [102, 123, 176], [164, 198, 260], [216, 265, 334], [50, 66, 83], [506, 650, 851]],
    senior: [[192, 237, 271], [287, 353, 401], [449, 548, 601], [592, 721, 779], [143, 173, 187], [1432, 1747, 1920]],
    family: [[178, 213, 308], [258, 314, 449], [415, 505, 660], [546, 673, 847], [128, 166, 209], [1281, 1525, 2033]],
  },
  3: {
    adult:  [[175, 215, 324], [253, 310, 466], [408, 496, 671], [538, 705, 899], [126, 164, 212], [1137, 1438, 2006]],
    senior: [[478, 583, 688], [716, 871, 1021], [1121, 1360, 1525], [1478, 1792, 1972], [357, 432, 477], [3218, 3907, 4447]],
    family: [[441, 502, 779], [641, 754, 1149], [1033, 1231, 1674], [1362, 1651, 2140], [319, 415, 536], [2875, 3358, 4796]],
  },
  D: [[23, 62, 57], [30, 83, 76], [45, 124, 114], [60, 165, 152], [15, 41, 38], [230, 620, 570]], // Columns: Individual, Senior, Family
};
// The brochure's list, and Mongolia, which Henry confirmed is Area 1 (26 December 2026)
const AREA1 = 'Australia, Bangladesh, Brunei, Cambodia, China, Hong Kong, India, Indonesia, Japan, South Korea, Laos, Macau, Maldives, Mongolia, Myanmar, New Zealand, Pakistan, Philippines, Singapore, Sri Lanka, Taiwan, Thailand, Vietnam'.split(', ');
const AREA3 = ['United States', 'Canada', 'Nepal', 'Tibet'];

const rate = (area, who, plan, row) => area === 'D' ? BROCHURE.D[row][WHO.indexOf(who)] : BROCHURE[area][who][row][PLANS.indexOf(plan)];
const table = (area, who, plan, days, annual) => {
  const r = row => rate(area, who, plan, row);
  if (annual) return r(5);
  const row = days <= 5 ? 0 : days <= 10 ? 1 : days <= 18 ? 2 : 3;
  let price = r(row);
  for (let left = days - 31; left > 0; left -= 7) price += r(4); // each extra week, or part of one
  return price;
};
// Worked out in whole sen: the group discount, 8% service tax on domestic trips, then stamp duty.
// Confirmed by Henry on 26 December 2026: 5% off for any two or more on a group policy, seniors included;
// stamp duty is RM10, waived when the premium is under RM150
const expected = ({ area, days = 0, annual = false, family = false, adults = 1, seniors = 0 }, plan) => {
  const gross = family ? table(area, 'family', plan, days, annual) : table(area, 'adult', plan, days, annual) * adults + table(area, 'senior', plan, days, annual) * seniors;
  const net = !family && adults + seniors >= 2 ? gross * 95 : gross * 100;
  const taxed = area === 'D' ? Math.floor((net * 108 + 50) / 100) : net;
  return (taxed + (taxed >= 15000 ? 1000 : 0)) / 100;
};
const money = n => n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const page = read('public/index.html');
// A top-level function or const, exactly as the page has it
const take = name => {
  const m = page.match(new RegExp(`^(?:const ${name} *= *[^\\n]*;(?: *//[^\\n]*)?$|const ${name} *= *[\\s\\S]*?^[\\]}];$|function ${name}\\([^\\n]*\\}(?: *//[^\\n]*)?$|function ${name}\\([\\s\\S]*?^\\}$)`, 'm'));
  assert.ok(m, `index.html no longer has ${name}`);
  return m[0];
};
// The page's own price code, with stand-ins for the parts of the screen it writes to. zh: as on the Chinese page
const siteIn = zh => new Function(`
  const ZH = ${zh};
  const screen = {}, document = { getElementById: id => (screen[id] ??= { textContent: '', style: {} }) };
  ${['say', 'PREMIUMS', 'getBracket', 'isGroup', 'applyTax', 'stampDutyAmount', 'taxInclNote', 'applyGroupDiscount', 'S', 'calcPremium', 'paxStr', 'cap', 'rm2', 'planLabel', 'planPriceNote', 'priceBreakdown',
    'AREA1_COUNTRIES', 'AREA3_COUNTRIES', 'AREA_RANK', 'areaForPlace', 'tripArea', 'parseDay', 'daysBetween', 'MAX_TRIP_DAYS'].map(take).join('\n')}
  return { areaForPlace, tripArea, daysBetween, MAX_TRIP_DAYS, show(trip, plan) {
    const { area, days = 0, annual = false, family = false, adults = 1, seniors = 0, children = 0 } = trip;
    Object.assign(S, { area: String(area), days: annual ? 365 : days, tripType: annual ? 'annual' : 'single', policyType: family ? 'family' : 'individual', adults, seniors, children, plan });
    calcPremium();
    return { total: S.totals[plan], shown: screen.pillAmount.textContent, items: priceBreakdown(), note: planPriceNote(plan) };
  } };`)();
const site = siteIn(false), siteZh = siteIn(true);
const label = (t, plan) => `Area ${t.area}, ${t.annual ? 'annual' : t.days + ' days'}, ${t.family ? 'family' : `${t.adults ?? 1} adult(s), ${t.seniors ?? 0} senior(s)`}, ${plan}`;
const check = (trip, plan) => { checkOn(site, trip, plan); checkOn(siteZh, trip, plan); };
const checkOn = (site, trip, plan) => {
  const s = site.show(trip, plan), want = expected(trip, plan);
  assert.equal(s.shown, 'RM ' + money(want), label(trip, plan));
  assert.ok(Math.abs(s.total - want) < 0.001, `${label(trip, plan)}: the price sent with the form is ${s.total}`);
  const sum = s.items.reduce((n, it) => n + it.value, 0);
  assert.ok(Math.abs(sum - want) < 0.006, `${label(trip, plan)}: the lines on the review page add up to ${sum}, not ${want}`);
};

const AREAS = [1, 2, 3, 'D'];
const PEOPLE = [{ adults: 1 }, { adults: 0, seniors: 1 }, { family: true, adults: 2, children: 2 }];

test('every trip length from 1 to 180 days, and annual, is priced as in the brochure', () => {
  let n = 0;
  for (const area of AREAS) for (const who of PEOPLE) for (const plan of PLANS) {
    for (let days = 1; days <= 180; days++) { check({ area, days, ...who }, plan); n++; }
    check({ area, annual: true, ...who }, plan); n++;
  }
  assert.equal(n, 4 * 3 * 3 * 181); assert.equal(site.MAX_TRIP_DAYS, 180);
});

test('groups of up to 10 adults and 10 seniors add up, with 5% off for two or more people, seniors included', () => {
  for (const area of AREAS) for (const plan of PLANS) for (const trip of [{ days: 4 }, { days: 8 }, { days: 14 }, { days: 25 }, { days: 40 }, { annual: true }])
    for (let adults = 0; adults <= 10; adults++) for (let seniors = adults ? 0 : 1; seniors <= 10; seniors++) check({ area, ...trip, adults, seniors }, plan);
});

test('a family pays one price, however many children', () => {
  for (const area of AREAS) for (const plan of PLANS) for (const adults of [1, 2]) for (const children of [0, 1, 3, 10])
    assert.equal(site.show({ area, days: 7, family: true, adults, children }, plan).total, expected({ area, days: 7, family: true }, plan));
});

test('the first and the last day of a trip both count', () => {
  assert.equal(site.daysBetween('2027-03-01', '2027-03-01'), 1);
  assert.equal(site.daysBetween('2027-03-01', '2027-03-05'), 5);
  assert.equal(site.daysBetween('2027-12-30', '2028-01-02'), 4);
  assert.equal(site.daysBetween('2028-02-28', '2028-03-01'), 3); // leap year
});

test('every country in the brochure is in the right area', () => {
  for (const c of AREA1) assert.equal(site.areaForPlace(c), '1', c);
  for (const c of AREA3) assert.equal(site.areaForPlace(c), '3', c);
  for (const c of ['United Kingdom', 'Saudi Arabia', 'Turkey', 'France', 'Bhutan', 'South Africa', 'Brazil']) assert.equal(site.areaForPlace(c), '2', c);
  assert.equal(site.areaForPlace('Malaysia'), 'D');
  // A trip through several areas pays the highest one
  assert.equal(site.tripArea(['Japan', 'France']), '2'); assert.equal(site.tripArea(['Japan', 'France', 'Nepal']), '3'); assert.equal(site.tripArea(['Malaysia', 'Japan']), '1'); assert.equal(site.tripArea(['Malaysia']), 'D');
});

test('the email to Henry carries the price the client saw', async () => {
  // No email ever leaves: fetch is replaced
  const real = { fetch: globalThis.fetch, warn: console.warn, error: console.error };
  let sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('siteverify')) return new Response(JSON.stringify({ success: true, action: 'submit_application', hostname: 'travel.henrylee.cc' }));
    sent.push({ url: String(url), mail: JSON.parse(init.body) }); return new Response('{"id":"test"}');
  };
  console.warn = console.error = () => {};
  try {
    const { onRequestPost } = await import('../functions/api/submit.ts');
    for (const trip of [{ area: 1, days: 7 }, { area: 2, days: 14, adults: 2 }, { area: 3, days: 40, family: true, adults: 2, children: 2 }, { area: 'D', days: 4 }, { area: 'D', annual: true, adults: 0, seniors: 1 }]) for (const plan of PLANS) {
      const s = site.show(trip, plan), form = new FormData(); sent = [];
      form.append('cf-turnstile-response', 'test');
      form.append('submission', JSON.stringify({
        product: { insuranceType: trip.annual ? 'annual' : 'single', policyType: trip.family ? 'family' : 'individual', coverageArea: { 1: 'area1', 2: 'area2', 3: 'area3', D: 'domestic' }[trip.area], departureDate: '2027-03-01', returnDate: '2027-03-07', selectedPlan: plan },
        quote: { total: s.total, items: s.items }, proposer: { fullName: 'Test Person', mobile: '012-345 6789', email: 'test@example.test' },
        paymentMethod: 'duitnow', insuredTravellers: [{ fullName: 'Test Person', idNumber: '', nationality: 'MY' }], nominees: [], flights: [],
      }));
      const r = await onRequestPost({ env: { RESEND_API_KEY: 'test', NOTIFICATION_EMAIL: 'henry@example.test', FROM_EMAIL: 'travel@example.test', TURNSTILE_SECRET: 'test' }, request: new Request('https://travel.henrylee.cc/api/submit', { method: 'POST', body: form }) });
      assert.equal(r.status, 200, `${label(trip, plan)}: ${await r.text()}`);
      assert.ok(sent.length >= 1 && sent.every(m => m.url.startsWith('https://api.resend.com/')));
      assert.ok(sent.some(m => m.mail.html.includes('RM ' + money(expected(trip, plan)))), label(trip, plan));
    }
  } finally { Object.assign(console, { warn: real.warn, error: real.error }); globalThis.fetch = real.fetch; }
});

test('the FAQ premium tables match the brochure', () => {
  const html = read('public/faq.html');
  const tables = [...html.matchAll(/<table>[\s\S]*?<\/table>/g)].map(m => [...m[0].matchAll(/<tr><td>([^<]*(?:day|week|Annual)[^<]*)<\/td>((?:<td>[\d,]+<\/td>)+)<\/tr>/g)].map(r => [...r[2].matchAll(/<td>([\d,]+)<\/td>/g)].map(c => +c[1].replace(/,/g, '')))).filter(t => t.length);
  assert.equal(tables.length, 4, 'the FAQ should have four premium tables');
  for (const a of [1, 2, 3]) assert.deepEqual(tables[a - 1], [...BROCHURE[a].adult, ...BROCHURE[a].senior, ...BROCHURE[a].family], `the Area ${a} table`);
  assert.deepEqual(tables[3], BROCHURE.D, 'the domestic table');
});

test('the FAQ lists the same Area 1 countries', () => {
  const lists = [...read('public/faq.html').matchAll(/Area 1(?:<\/strong>)? \(Asia Pacific\): ([^.]+)\./g)].map(m => m[1].replace('Korea', 'South Korea').split(/, | and /));
  assert.deepEqual(lists, [AREA1, AREA1]);
});

test('the example trips and the prices quoted in words are right', () => {
  const html = read('public/faq.html'), short = n => 'RM' + (Number.isInteger(n) ? n.toLocaleString('en-MY') : money(n));
  const EXAMPLES = { '7 days in Japan, one adult': { area: 1, days: 7 }, '10 days in Korea, family of four': { area: 1, days: 10, family: true, adults: 2 }, '14 days in Europe, two friends on one group policy': { area: 2, days: 14, adults: 2 },
    '10 days in the USA, one adult': { area: 3, days: 10 }, 'A year of trips in Asia, one adult': { area: 1, annual: true }, '7 days in Japan, one senior aged 71 to 85': { area: 1, days: 7, adults: 0, seniors: 1 }, '4 days in Sabah, one adult': { area: 'D', days: 4 } };
  const found = [...html.matchAll(/<div class="example-title">([^<]+)<\/div>.*?<div class="example-prices">(.*?)<\/div>/g)];
  assert.deepEqual(found.map(f => f[1]).sort(), Object.keys(EXAMPLES).sort());
  for (const [, title, prices] of found) for (const [, plan, price] of prices.matchAll(/<span>(\w+) <strong>([^<]+)<\/strong>/g)) assert.equal(price, short(expected(EXAMPLES[title], plan === 'Domestic' ? 'essential' : plan.toLowerCase())), `${title}, ${plan}`);
  // The answers in words, in what people read and in what Google reads
  const words = [...html.matchAll(/A 7-day trip to Japan costs (RM[\d.,]+) on Basic, (RM[\d.,]+) on Essential or (RM\d+) on Deluxe/g)];
  assert.equal(words.length, 2);
  for (const w of words) assert.deepEqual(w.slice(1), PLANS.map(p => short(expected({ area: 1, days: 7 }, p))));
  const annual = [...html.matchAll(/pays (RM[\d,]+) a year on Essential \((RM[\d,]+) with stamp duty\)[^.]*at (RM\d+) each/g)];
  assert.equal(annual.length, 2);
  for (const a of annual) assert.deepEqual(a.slice(1), [short(455), short(expected({ area: 1, annual: true }, 'essential')), short(expected({ area: 1, days: 7 }, 'essential'))]);
  assert.ok(html.split('from RM47').length + html.split('From RM47').length - 2 >= 3);
  assert.equal(expected({ area: 1, days: 5 }, 'basic'), 47); assert.equal(expected({ area: 1, days: 5 }, 'essential'), 58);
  for (const f of ['public/index.html', 'public/faq.html']) for (const m of read(f).matchAll(/Essential plan from (RM[\d.,]+\d)/g)) assert.equal(m[1], 'RM58', f);
  const llms = read('public/llms.txt'); assert.ok(llms.includes('from RM47 for 1 to 5 days') && llms.includes('RM23 for domestic'), 'llms.txt');
});

test('the discount and the review page say "group" for any two people, but not for one or a family', () => {
  for (const [who, group] of [[{ adults: 2 }, true], [{ adults: 1, seniors: 1 }, true], [{ adults: 0, seniors: 2 }, true], [{ adults: 1 }, false], [{ adults: 0, seniors: 1 }, false], [{ family: true, adults: 2, children: 2 }, false]]) {
    const s = site.show({ area: 1, days: 7, ...who }, 'essential');
    assert.equal(s.items.some(i => i.label === '5% Group Discount'), group, JSON.stringify(who)); assert.equal(/5% group discount/.test(s.note), group, JSON.stringify(who));
  }
  assert.ok(page.includes("isGroup()?'Group':'Individual'"), 'the review page');
});
