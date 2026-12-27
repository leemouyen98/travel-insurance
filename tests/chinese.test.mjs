// Checks on the Chinese pages (public/zh). They are built from the English ones: npm run zh. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAGES } from '../tools/build-zh.mjs';
import { PLACES } from '../tools/zh-places.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const words = html => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');

test('the Chinese pages are up to date with the English ones', () => {
  for (const [f, build] of Object.entries(PAGES)) assert.ok(read('public/' + f) === build(), `${f} is out of date: run npm run zh`);
});

test('every table and example on the Chinese FAQ has the same numbers as the English one', () => {
  const cells = f => [...read(f).matchAll(/<td>([^<]*)<\/td>/g)].map(m => m[1].replace(/[^\d.,✕]/g, '')).filter(Boolean), en = cells('public/faq.html'), zh = cells('public/zh/faq.html');
  const figures = c => c.filter(x => /^(?:[\d,.]+|✕)$/.test(x));
  assert.ok(en.length > 150); assert.deepEqual(figures(zh), figures(en));
  const prices = f => [...read(f).matchAll(/<strong>(RM[\d.,]+)<\/strong>/g)].map(m => m[1]);
  assert.ok(prices('public/faq.html').length); assert.deepEqual(prices('public/zh/faq.html'), prices('public/faq.html'));
});

test('every figure in an English answer is in the Chinese one', () => {
  const answers = f => [...read(f).matchAll(/<details class="q" id="([^"]+)"><summary><h3>.*?<\/h3><\/summary><div class="answer">(.*?)<\/div>/g)].map(m => [m[1], m[2].replace(/<[^>]+>/g, ' ')]);
  const zh = Object.fromEntries(answers('public/zh/faq.html')), en = answers('public/faq.html');
  assert.ok(en.length > 20); assert.equal(en.length, Object.keys(zh).length);
  // Every RM amount, percentage and phone number. RM1 million is RM100 万
  for (const [id, text] of en) for (const n of text.replace(/RM1 million/g, 'RM100 万').match(/RM[\d.,]*\d(?: 万)?|\d+%|\+603[ \d]+\d/g) || []) assert.ok(zh[id].includes(n), `${id}: ${n}`);
});

test('Google reads the same Chinese questions people see', () => {
  const html = read('public/zh/faq.html'), page = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'][0];
  assert.equal(page.mainEntity.length, [...html.matchAll(/<details class="q" id="/g)].length);
  for (const q of page.mainEntity) { assert.ok(html.includes(`>${q.name}</h3>`), q.name); assert.ok(!/[<>]|undefined/.test(q.acceptedAnswer.text)); }
});

test('the Chinese pages stay in Chinese when you follow a link', () => {
  for (const f of ['public/zh/index.html', 'public/zh/faq.html']) {
    const html = words(read(f));
    assert.ok(!/href="\/faq(?![^>]*data-lang)/.test(html), f); assert.ok(!/href="\/"(?![^>]*data-lang)/.test(html), f);
  }
});

test('every country in the nationality list has a Chinese name', () => {
  const list = read('public/index.html').match(/const COUNTRY_OPTIONS=[\s\S]*?`;/)[0];
  const names = [...list.matchAll(/value="[A-Z]{2}"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.ok(names.length > 180); assert.deepEqual(names.filter(n => !PLACES[n]), []);
});

test('the email to Henry is in English, and says when the client used the Chinese page', async () => {
  // No email ever leaves: fetch is replaced
  const real = { fetch: globalThis.fetch, warn: console.warn, error: console.error }; let sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('siteverify')) return new Response(JSON.stringify({ success: true, action: 'submit_application', hostname: 'travel.henrylee.cc' }));
    sent.push(JSON.parse(init.body)); return new Response('{"id":"test"}');
  };
  console.warn = console.error = () => {};
  try {
    const { onRequestPost } = await import('../functions/api/submit.ts');
    const send = async (language, name = 'Test Person', slip) => {
      const form = new FormData(); sent = [];
      form.append('cf-turnstile-response', 'test');
      form.append('submission', JSON.stringify({ language, product: { insuranceType: 'single', policyType: 'individual', coverageArea: 'area1', departureDate: '2027-03-01', returnDate: '2027-03-07', selectedPlan: 'essential' },
        quote: { total: 84, items: [{ label: 'Essential Plan · 1 adult · 7 days', value: 84 }, { label: 'Stamp Duty', value: 0 }] }, proposer: { fullName: 'Test Person', mobile: '012-345 6789', email: 'test@example.test' },
        paymentMethod: 'duitnow', insuredTravellers: [{ fullName: name, idNumber: '', nationality: 'MY' }], nominees: [], flights: [] }));
      if (slip) form.append('paymentSlip', slip);
      const r = await onRequestPost({ env: { RESEND_API_KEY: 'test', NOTIFICATION_EMAIL: 'henry@example.test', FROM_EMAIL: 'travel@example.test', TURNSTILE_SECRET: 'test' }, request: new Request('https://travel.henrylee.cc/api/submit', { method: 'POST', body: form }) });
      return { status: r.status, body: await r.json(), html: sent[0]?.html || '' };
    };
    const zh = await send('zh'), en = await send('en');
    assert.equal(zh.status, 200); assert.ok(zh.html.includes('Applied on the Chinese page')); assert.ok(!en.html.includes('Applied on the Chinese page'));
    const bad = await send('zh', ''); assert.equal(bad.status, 400); assert.equal(bad.body.code, 'names');
  } finally { Object.assign(console, { warn: real.warn, error: real.error }); globalThis.fetch = real.fetch; }
});
