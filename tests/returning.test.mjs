// Checks on the email to Henry and his WhatsApp messages for a returning client. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEmail } from '../functions/_lib/email.ts';

const payload = (over = {}, product = {}) => ({
  language: 'en', returning: true, changes: '', paymentMethod: 'duitnow', nominees: [], flights: [],
  proposer: { name: 'Test Person', mobile: '012-345 6789', email: '' },
  product: { insuranceType: 'single', policyType: 'individual', coverageArea: 'area1', destinations: 'Japan', destinationsShown: ['Japan'], departureDate: '16 Jan 2027', returnDate: '22 Jan 2027', selectedPlan: 'essential', ...product },
  quote: { total: 84, items: [] },
  insuredTravellers: [{ fullName: 'Test Person', dateOfBirth: '15 Jan 1990', ageBand: 'Adult', fromLastTime: true }], ...over,
});
const send = (...a) => buildEmail({ ref: 'TM-261227-TEST', payload: payload(...a), source: 'wizard', hasSlip: true });
// The WhatsApp messages in the email's buttons, in order
const messages = mail => [...mail.html.matchAll(/https:\/\/wa\.me\/60123456789\?text=([^"&]+)/g)].map(m => decodeURIComponent(m[1].replace(/&#39;/g, "'")));

test('a returning client: what to look up, and both messages, starting with a wave', () => {
  const mail = send(), [back, home] = messages(mail);
  assert.match(mail.subject, /Returning client/); assert.match(mail.html, /From the last application/); assert.match(mail.text, /RETURNING CLIENT/);
  assert.match(mail.html, /15 Jan 1990/); assert.ok(!/>Nationality</.test(mail.html), 'no guessed nationality');
  assert.ok(back.startsWith('👋 Hi Test Person, good day! Welcome back')); assert.ok(back.includes('for Japan, 16/01/2027 to 22/01/2027')); assert.ok(back.includes('no need to send them again'));
  assert.ok(home.startsWith('👋 Hi Test Person, good day! Welcome home')); assert.ok(home.includes('trip to Japan.')); assert.ok(home.includes('30 days'));
});

test('changes are shown to Henry safely, and change the message', () => {
  const mail = send({ changes: 'New passport <b>K123</b>' });
  assert.match(mail.html, /New passport &lt;b&gt;K123/); assert.ok(!mail.html.includes('<b>K123'));
  assert.ok(messages(mail)[0].includes('with the changes you have told me')); assert.ok(!messages(mail)[0].includes('K123'));
});

test('a new client gets the usual message, and welcome home', () => {
  const mail = send({ returning: false, insuredTravellers: [{ fullName: 'Test Person', nationality: 'MY', idNumber: '900115145678' }] }), sent = messages(mail);
  assert.ok(!/Returning client/i.test(mail.html + mail.subject + mail.text)); assert.equal(sent.length, 2);
  assert.match(sent[0], /this is Henry Lee/); assert.match(sent[1], /Welcome home/);
});

test('annual cover has no return date, so no welcome home', () => {
  const sent = messages(send({}, { insuranceType: 'annual', returnDate: '15 Jan 2028' }));
  assert.equal(sent.length, 1); assert.ok(sent[0].includes('annual travel insurance application, starting 16/01/2027'));
});

test('several countries, no country, and Chinese all read properly', () => {
  assert.ok(messages(send({}, { destinationsShown: ['Japan', 'South Korea', 'Taiwan'] }))[1].includes('to Japan, South Korea & Taiwan.'));
  const none = messages(send({}, { destinations: '', destinationsShown: [] }));
  assert.ok(none[0].includes('application for 16/01/2027 to')); assert.ok(none[1].includes('a wonderful trip.'));
  const zh = messages(send({ language: 'zh' }, { destinationsShown: ['日本', '韩国'] }));
  assert.ok(zh[0].startsWith('👋 Hi Test Person，您好！欢迎回来')); assert.ok(zh[0].includes('前往日本、韩国的旅游保险申请')); assert.ok(zh[1].includes('在日本、韩国玩得开心'));
});

test('the WhatsApp buttons reach a Malaysian mobile however it was typed, and a foreign one as given', () => {
  const to = mobile => send({ proposer: { name: 'Test Person', mobile, email: '' } }).html.match(/wa\.me\/(\d+)/)?.[1];
  for (const v of ['012 612 3540', '126123540', '+60126123540', '60126123540', '+60 (0)12-612 3540', '0060126123540']) assert.equal(to(v), '60126123540', v);
  assert.equal(to('+65 9123 4567'), '6591234567'); assert.equal(to('+1 212 555 0100'), '12125550100');
});
