// Checks that nobody reaches payment with a required detail missing, or an age the price doesn't fit. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
// A top-level function or one-line const, exactly as the page has it
const take = name => {
  const m = page.match(new RegExp(`^(?:const ${name}=[^\\n]*;(?: *//[^\\n]*)?$|function ${name}\\([^\\n]*\\}(?: *//[^\\n]*)?$|function ${name}\\([\\s\\S]*?^\\}$)`, 'm'));
  assert.ok(m, `index.html no longer has ${name}`);
  return m[0];
};
// The page's own checks, with the boxes given as { id: value }
const problems = (boxes, { policyType = 'individual', start = day(30), zh = false, ids = ['a0'], returning = false } = {}) => new Function('boxes', 'S', 'ids', `
  const ZH = ${zh};
  const document = { getElementById: id => id in boxes ? { id, value: boxes[id] } : null };
  const clearAgeWarning = () => {};
  ${['say', 'parseDay', 'ageBandFromId', 'ageFromParts', 'travellerIds', 'isNew', 'isQuick', 'shortContact', 'eligibilityIssue', 'realDay', 'nricBirth', 'dobText', 'dobProblem', 'isMalaysian', 'hasIC', 'birthInput', 'travellerBirth', 'travellerProblems', 'contactProblems'].map(take).join('\n')}
  return [...ids.flatMap(travellerProblems), ...contactProblems()].map(([el, msg]) => [el.id, msg]);
`)(boxes, { policyType, returning, tripType: 'single', dateFrom: start, ...Object.fromEntries([['adults', 'a'], ['seniors', 's'], ['children', 'c']].map(([k, c]) => [k, ids.filter(id => id[0] === c).length])) }, ids);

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

const last = (dob, id = 'a0', fresh = '') => ({ phoneInput: '012 345 6789', emailInput: '', addressInput: '', occInput: '', [`name-${id}`]: 'Test Person', [`new-${id}`]: fresh, [`country-${id}`]: 'MY', [`nric-${id}`]: '', [`dob-input-${id}`]: dob });

test('a returning client needs only a name, date of birth and mobile number', () => {
  assert.deepEqual(problems(last(born(35)), { returning: true }), []);
  assert.deepEqual(where(problems({ ...last(''), 'name-a0': '', phoneInput: '' }, { returning: true })), ['name-a0', 'dob-input-a0', 'phoneInput']);
  assert.ok(problems(last(born(35))).length > 1, 'the shortcut has to be switched on');
});

test('a returning client is still stopped at the wrong age', () => {
  assert.deepEqual(where(problems(last(born(86), 's0'), { returning: true, ids: ['s0'] })), ['dob-input-s0']);
  assert.equal(problems(last(born(71)), { returning: true }).length, 1);
});

test('a new traveller in a returning group gives an IC or passport number, and traveller 1 the contact details', () => {
  const ids = ['a0', 'a1'], opts = { returning: true, ids };
  assert.deepEqual(where(problems({ ...last(born(35)), ...last('', 'a1', '1') }, opts)), ['nric-a1']);
  assert.deepEqual(where(problems({ ...last(born(35), 'a1'), ...last('', 'a0', '1') }, opts)), ['nric-a0', 'emailInput', 'addressInput', 'occInput']);
});

test('a date of birth can be typed as digits, with or without slashes, and has to be whole and real', () => {
  const dobText = new Function(`${take('dobText')}; return dobText;`)();
  for (const [typed, shown] of [['15011990', '15/01/1990'], ['1501', '15/01'], ['15', '15'], ['5/1/1990', '05/01/1990'], ['15-01-1990', '15/01/1990'], ['1990-01-15', '15/01/1990'], ['', '']]) assert.equal(dobText(typed), shown, typed);
  assert.deepEqual(problems(foreign('15/01/1990')), []);
  const said = dob => problems(foreign(dob)).map(([, msg]) => msg).join();
  assert.match(said(''), /enter the date of birth/); assert.match(said('15/01/90'), /full date/); assert.match(said('31/02/1990'), /doesn't exist/); assert.match(said('01/15/1990'), /doesn't exist/);
});

test('a Malaysian mobile number reads the same however autofill gives it', () => {
  const phoneText = new Function(`${take('phoneText')}; return phoneText;`)();
  for (const v of ['126123540', '0126123540', '+60126123540', '60126123540', '+60 12-612 3540', '+60 (0)12 612 3540', '0060126123540', ' 012-612 3540 ']) assert.equal(phoneText(v), '012 612 3540', v);
  assert.equal(phoneText('+601112345678'), '011 1234 5678'); assert.equal(phoneText('1112345678'), '011 1234 5678');
  for (const v of ['+65 9123 4567', '+1 212 555 0100', '03-1234 5678', '0123', '']) assert.equal(phoneText(v), v);
  assert.deepEqual(where(problems({ ...local('900115-14-5678'), phoneInput: '012 345 678' })), ['phoneInput']);
});
