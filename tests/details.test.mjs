// Checks that nobody reaches payment with a required detail missing, or an age the price doesn't fit. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
// A top-level function or one-line const, exactly as the page has it
const take = name => {
  const m = page.match(new RegExp(`^(?:const ${name}=[^\\n]*;$|function ${name}\\([^\\n]*\\}(?: *//[^\\n]*)?$|function ${name}\\([\\s\\S]*?^\\}$)`, 'm'));
  assert.ok(m, `index.html no longer has ${name}`);
  return m[0];
};
// The page's own checks, with the boxes given as { id: value }
const problems = (boxes, { policyType = 'individual', start = day(30), zh = false, ids = ['a0'] } = {}) => new Function('boxes', 'S', 'ids', `
  const ZH = ${zh};
  const document = { getElementById: id => id in boxes ? { id, value: boxes[id] } : null };
  const clearAgeWarning = () => {};
  ${['say', 'parseDay', 'ageBandFromId', 'ageFromParts', 'eligibilityIssue', 'realDay', 'nricBirth', 'isMalaysian', 'birthInput', 'travellerBirth', 'travellerProblems', 'contactProblems'].map(take).join('\n')}
  return [...ids.flatMap(travellerProblems), ...contactProblems()].map(([el, msg]) => [el.id, msg]);
`)(boxes, { policyType, tripType: 'single', dateFrom: start }, ids);

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
// Someone who turned this age yesterday, or turns it tomorrow (offset 1)
const born = (age, offset = -1) => { const d = new Date(); d.setDate(d.getDate() + offset); d.setFullYear(d.getFullYear() - age); return iso(d); };
const contact = { emailInput: 'name@example.test', phoneInput: '012 345 6789', addressInput: '1 Test Street', occInput: 'Teacher' };
const local = (ic, id = 'a0') => ({ ...contact, [`name-${id}`]: 'Test Person', [`country-${id}`]: 'MY', [`nric-${id}`]: ic, [`dob-input-${id}`]: '' });
const foreign = (dob, id = 'a0') => ({ ...contact, [`name-${id}`]: 'Test Person', [`country-${id}`]: 'SG', [`nric-${id}`]: 'K1234567', [`dob-input-${id}`]: dob });
const where = list => list.map(([id]) => id);

test('a complete application goes through', () => {
  assert.deepEqual(problems(local('900115-14-5678')), []);
  assert.deepEqual(problems(foreign(born(35))), []);
});

test('every starred box left empty is asked for, in the order it appears', () => {
  const blank = { 'name-a0': '  ', 'country-a0': 'MY', 'nric-a0': '', 'dob-input-a0': '', emailInput: '', phoneInput: '', addressInput: ' ', occInput: '' };
  assert.deepEqual(where(problems(blank)), ['name-a0', 'nric-a0', 'emailInput', 'phoneInput', 'addressInput', 'occInput']);
  assert.deepEqual(where(problems({ ...blank, 'country-a0': 'SG' })).slice(0, 3), ['name-a0', 'nric-a0', 'dob-input-a0']);
  for (const [, msg] of problems(blank, { zh: true })) assert.match(msg, /^请填写/);
});

test('an IC number has to be whole and start with a real date', () => {
  for (const ic of ['900115-14-567', '900230-14-5678', '901301-14-5678']) assert.deepEqual(where(problems(local(ic))), ['nric-a0'], ic);
});

test('an email or mobile number that cannot be right is stopped', () => {
  assert.deepEqual(where(problems({ ...local('900115-14-5678'), emailInput: 'name@example', phoneInput: '0123' })), ['emailInput', 'phoneInput']);
});

test('ages the policy does not take are stopped, right up to the birthday', () => {
  const stopped = (age, id, policyType, offset) => problems(foreign(born(age, offset), id), { policyType, ids: [id] }).length > 0;
  assert.equal(stopped(85, 's0'), false); assert.equal(stopped(86, 's0'), true); assert.equal(stopped(86, 's0', 'individual', 1), false);
  assert.equal(stopped(70, 'a0'), false); assert.equal(stopped(71, 'a0'), true); assert.equal(stopped(70, 's0'), true);
  assert.equal(stopped(18, 'a0', 'family'), false); assert.equal(stopped(17, 'a0', 'family'), true); assert.equal(stopped(71, 'a0', 'family'), true);
  assert.equal(stopped(23, 'c0', 'family'), false); assert.equal(stopped(24, 'c0', 'family'), true);
  assert.equal(problems(foreign(day(5))).length, 1); // not born yet
});

test('a baby has to be 30 days old when the trip starts', () => {
  assert.equal(problems(foreign(day(-10)), { start: day(19) }).length, 1);
  assert.equal(problems(foreign(day(-10)), { start: day(20) }).length, 0);
});

test('every traveller is checked, not only the first', () => {
  const two = { ...local('900115-14-5678'), ...local('', 'a1') };
  assert.deepEqual(where(problems(two, { ids: ['a0', 'a1'] })), ['nric-a1']);
});
