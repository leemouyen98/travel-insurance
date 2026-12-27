// Builds the Chinese pages from the English ones. Run after any change to public/index.html or public/faq.html:
//   npm run zh          (npm run zh -- --check only says whether they are up to date)
// Same pages, same code and same prices: only the words change. The words are in zh-words.mjs (the form) and
// zh-faq.mjs (the FAQ), and the words the form's script uses sit beside the English in index.html, in say().
// It stops with a message if an English text has changed, or a new one has no Chinese yet.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PLACES } from './zh-places.mjs';
import { FORM } from './zh-words.mjs';
import { FAQ } from './zh-faq.mjs';

const SITE = 'https://travel.henrylee.cc', file = f => fileURLToPath(new URL('../public/' + f, import.meta.url));
const read = f => readFileSync(file(f), 'utf8');

const once = (html, from, to) => {
  if (html.split(from).length !== 2) throw new Error('Expected exactly once: ' + from.slice(0, 120));
  return html.replace(from, () => to);
};
// Runs fn on the page outside its scripts and styles, so none of the code is changed
const outsideCode = (html, fn) => html.split(/(<(?:script|style)\b[\s\S]*?<\/(?:script|style)>)/).map((part, i) => i % 2 ? part : fn(part)).join('');

function translate(html, words, name) {
  // Longest first, so a short text never replaces part of a longer one
  const pairs = [...words].sort((a, b) => b[0].length - a[0].length), used = new Set();
  html = outsideCode(html, part => {
    const slots = [];
    pairs.forEach(([en, zh], i) => { if (part.includes(en)) { used.add(i); part = part.split(en).join(`\u0001${slots.push(zh) - 1}\u0002`); } });
    return part.replace(/\u0001(\d+)\u0002/g, (_, i) => slots[i]);
  });
  const gone = pairs.filter((_, i) => !used.has(i)).map(p => p[0]);
  if (gone.length) throw new Error(`${name} no longer has this English text, so change it in the word list too:\n  ` + gone.join('\n  '));
  return html;
}

// Names and terms that stay in English on the Chinese pages
const KEEP = /Henry Lee|henrylee\.cc|Tokio Marine Insurans \(Malaysia\) Berhad|Tokio Marine Travel Assistance|Tokio Marine Explorer|Tokio Marine|Explorer|WhatsApp|Henry|Basic|Essential|Deluxe|Area|DuitNow|Touch 'n Go|eWallet|Emily Wong|Li Jiun|Seet Jiun Wen|Mastercard Flight Delay (?:Lounge|Pass)|COVID-19|CFAR|MDRT|PIDM|PDPA|Mpox|JPG|PNG|PDF|FAQ|QR|App|RM[\d.,]*|name@email\.com|\d+MB|cover note|KL\b/g;
function leftovers(html, name) {
  const left = [];
  outsideCode(html, part => {
    part = part.slice(part.includes('<body') ? part.indexOf('<body') : 0).replace(/<!--[\s\S]*?-->/g, '').replace(/<blockquote lang="en">[\s\S]*?<\/blockquote>/g, '').replace(/<div [^>]*id="navLang"[\s\S]*?<\/div>/g, '');
    const said = [...part.replace(/<[^>]+>/g, '\n').split('\n'), ...[...part.matchAll(/\s(?:placeholder|aria-label|alt|title)="([^"]*)"/g)].map(m => m[1])];
    for (const t of said) if (/[A-Za-z]{2}/.test(t.replace(/&[a-z]+;|&#\w+;/g, ' ').replace(KEEP, ''))) left.push(t.trim());
    return '';
  });
  if (left.length) throw new Error(`${name}: no Chinese yet for:\n  ` + [...new Set(left)].join('\n  '));
}

// The part of the page Google and WhatsApp read
function head(html, path, { title, desc, ogTitle = title, ogDesc = desc, source }) {
  html = once(html, '<html lang="en">', '<html lang="zh-Hans-MY">');
  html = html.replace(/<title>.*?<\/title>/, () => `<title>${title}</title>`);
  const meta = (name, value, needed = true) => {
    const re = new RegExp('(<meta (?:name|property)="' + name + '" content=")[^"]*(")');
    if (re.test(html)) html = html.replace(re, (_, a, b) => a + value + b); else if (needed) throw new Error('No ' + name);
  };
  const image = SITE + '/assets/og-travel-zh.jpg', alt = 'Henry Lee：Tokio Marine Explorer 旅游保险，Essential 计划 RM58 起';
  meta('description', desc); meta('og:title', ogTitle); meta('og:description', ogDesc); meta('og:url', `${SITE}/zh${path}`);
  meta('og:locale', 'zh_MY'); meta('og:image', image); meta('og:image:alt', alt);
  meta('twitter:title', ogTitle, false); meta('twitter:description', ogDesc, false); meta('twitter:image', image, false); meta('twitter:image:alt', alt, false);
  html = once(html, `<link rel="canonical" href="${SITE}${path}">`, `<link rel="canonical" href="${SITE}/zh${path}">`);
  return once(html, '<!DOCTYPE html>\n', `<!DOCTYPE html>\n<!-- Built from ${source} by tools/build-zh.mjs. Change that file and run npm run zh; don't edit this one. -->\n`);
}
// Links that have a Chinese page go to it
const links = html => outsideCode(html, p => p.replace(/href="\/faq(#[^"]*)?"/g, 'href="/zh/faq$1"').replace(/href="\/"/g, 'href="/zh/"').replace(/href="https:\/\/www\.henrylee\.cc\/"/g, 'href="https://www.henrylee.cc/zh/"').replace(/href="https:\/\/www\.henrylee\.cc\/schedule\/clarity\/"/g, 'href="https://www.henrylee.cc/zh/schedule/clarity/"'));
// The language switch, turned round: 中 is the page in use and EN is the link
const button = (html, to) => {
  const re = /<div class="nav-lang" id="navLang">.*?<a [^>]*onclick="([^"]*)">中<\/a><\/div>/;
  if (!re.test(html)) throw new Error('No language switch');
  return html.replace(re, (_, click) => `<div class="nav-lang" id="navLang"><a href="${to}" data-lang="en" lang="en" hreflang="en" aria-label="English" onclick="${click.replace("'zh'", "'en'")}">EN</a><span class="sep" aria-hidden="true">|</span><span class="active" lang="zh" aria-current="true">中</span></div>`);
};

export function buildForm() {
  let html = translate(read('index.html'), FORM, 'index.html');
  html = head(html, '/', {
    title: 'Tokio Marine Explorer 旅游保险 | Henry Lee', source: 'public/index.html',
    desc: '几分钟就知道旅游保险的保费。比较 Basic、Essential 和 Deluxe 计划，在线向您的 Tokio Marine 顾问 Henry Lee 提交申请。',
    ogDesc: '几分钟就知道旅游保险的保费。比较计划，在线提交申请。',
  });
  html = once(button(links(html), '/'), 'const PLACE_ZH={};', 'const PLACE_ZH=' + JSON.stringify(PLACES) + ';');
  leftovers(html, 'zh/index.html');
  return html;
}

export function buildFaq() {
  let html = translate(read('faq.html'), FAQ, 'faq.html');
  html = head(html, '/faq', {
    title: 'Explorer 旅游保险：计划、保费与常见问题 | Henry Lee', ogTitle: 'Tokio Marine Explorer：计划、保费与常见问题', source: 'public/faq.html',
    desc: 'Tokio Marine Explorer 各计划保什么、您的行程要多少保费，以及关于海外医药费、CFAR、航班延误、家庭计划和索赔的解答。',
  });
  html = button(links(html), '/faq');
  // The copy of the questions that search engines read is made from the Chinese answers on the page
  const plain = h => h.replace(/<\/(?:p|li)>|<br>/g, ' ').replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/([。：；，？]) /g, '$1').trim();
  const qa = [...html.matchAll(/<details class="q" id="[^"]+"><summary><h3>(.*?)<\/h3><\/summary><div class="answer">(.*?)<\/div>/g)].map(m => ({ '@type': 'Question', name: plain(m[1]), acceptedAnswer: { '@type': 'Answer', text: plain(m[2]) } }));
  const ld = html.match(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/), data = JSON.parse(ld[1]), [page, crumbs] = data['@graph'];
  if (qa.length !== page.mainEntity.length) throw new Error(`faq.html shows ${qa.length} questions but gives Google ${page.mainEntity.length}`);
  Object.assign(page, { '@id': SITE + '/zh/faq#faq', url: SITE + '/zh/faq', name: 'Tokio Marine Explorer 旅游保险：计划、保费与常见问题', inLanguage: 'zh-Hans-MY', mainEntity: qa });
  page.author.jobTitle = '保险顾问';
  Object.assign(crumbs.itemListElement[0], { name: '在线报价', item: SITE + '/zh/' }); Object.assign(crumbs.itemListElement[1], { name: '计划与常见问题', item: SITE + '/zh/faq' });
  html = html.replace(ld[1], () => JSON.stringify(data, null, 1));
  leftovers(html, 'zh/faq.html');
  return html;
}

export const PAGES = { 'zh/index.html': buildForm, 'zh/faq.html': buildFaq };
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  for (const [f, build] of Object.entries(PAGES)) {
    const page = build();
    if (process.argv.includes('--check')) {
      const same = existsSync(file(f)) && read(f) === page;
      console.log(same ? f + ' is up to date' : f + ' is OUT OF DATE: run npm run zh');
      if (!same) process.exitCode = 1;
    } else { mkdirSync(file('zh'), { recursive: true }); writeFileSync(file(f), page); console.log(f + ' written'); }
  }
}
