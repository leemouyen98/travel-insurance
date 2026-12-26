// email-style.js
// The one look shared by the emails Henry gets from the PA, travel, home, biz and insurance-form
// sites. This file is the same in all five repos: change it in one, copy it to the others.
// Only the theme differs: `colour` is the background of that site's icon (favicon.svg), and `ink`
// is the shade used for small text on white (the same colour, or a darker one if it's too light to read).
// Email-safe: tables, inline styles, system fonts, no images.

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function emailStyle({ name, colour, ink = colour }) {
  const C = {
    bg: "#fbf8f3", card: "#ffffff", line: "#e6e0d6", ink: "#16181d", ink2: "#5d6270", wash: "#f7f2eb",
    colour, accent: ink,
    okBg: "#e5f4ec", okInk: "#1d6b45", warnBg: "#fdf3e1", warnLine: "#f0d9a8", warnInk: "#7a4b06",
  };
  const table = 'role="presentation" cellpadding="0" cellspacing="0"';

  // A label and its value. valueHtml is HTML: escape it first
  const row = (label, valueHtml, strong = false) => `
  <tr>
    <td style="padding:9px 12px 9px 0;border-top:1px solid ${C.line};color:${C.ink2};font-size:14px;line-height:1.45;vertical-align:top;width:38%">${escapeHtml(label)}</td>
    <td style="padding:9px 0;border-top:1px solid ${C.line};color:${C.ink};font-size:14px;line-height:1.45;vertical-align:top;font-weight:${strong ? 700 : 500}">${valueHtml}</td>
  </tr>`;

  const section = (title, rows) => `
  <tr><td style="padding:28px 24px 0">
    <p style="margin:0 0 8px;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.accent}">${escapeHtml(title)}</p>
    <table ${table} width="100%" style="border-collapse:collapse">${rows}</table>
  </td></tr>`;

  const soft = html => `<span style="color:${C.ink2}">${html}</span>`;
  const mark = html => `<span style="color:${C.accent};font-weight:700">${html}</span>`;
  const link = (href, text) => `<a href="${escapeHtml(href)}" style="color:${C.ink};text-decoration:underline">${escapeHtml(text)}</a>`;

  const chip = (text, ok) =>
    `<span style="display:inline-block;margin:0 6px 6px 0;padding:5px 10px;border-radius:999px;font-size:13px;font-weight:600;background:${ok ? C.okBg : C.warnBg};color:${ok ? C.okInk : C.warnInk}">${escapeHtml(text)}</span>`;

  // Table-based so the button renders in Outlook as well as Gmail and Apple Mail
  const button = (href, label, primary) => `
  <td style="padding:0 8px 8px 0">
    <table ${table}><tr>
      <td style="border-radius:10px;background:${primary ? C.accent : C.card};border:1px solid ${primary ? C.accent : C.line}">
        <a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 16px;font-family:${FONT};font-size:15px;font-weight:700;color:${primary ? "#ffffff" : C.ink};text-decoration:none;border-radius:10px;white-space:nowrap">${escapeHtml(label)}</a>
      </td>
    </tr></table>
  </td>`;

  // The whole email, top to bottom. Every part but the first three is optional.
  //   eyebrow    "New application · PA-261226-K7QM"
  //   heading    whose it is
  //   sections   HTML from section()
  //   received, lines [text], amount, amountNote, underAmount, chips (HTML), summary (HTML),
  //   flagsTitle, flags [text], flagsCalm (true: only side notes, so not amber),
  //   flagsOk (text of a green box when there's nothing to check),
  //   buttons (HTML), note, footer, title, preheader
  const page = o => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${escapeHtml(o.title || o.heading)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:${FONT};color:${C.ink};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all">${escapeHtml(o.preheader || "")}</div>
<table ${table} width="100%" style="background:${C.bg};font-family:${FONT}">
<tr><td align="center" style="padding:24px 12px">
<table ${table} width="100%" style="max-width:600px;background:${C.card};border:1px solid ${C.line};border-radius:16px;border-collapse:separate">

  <!-- The site, in its icon's colour -->
  <tr><td bgcolor="${C.colour}" style="background:${C.colour};border-radius:15px 15px 0 0;padding:16px 24px;font-family:${SERIF};font-size:20px;line-height:1.3;font-weight:700;color:#ffffff">${escapeHtml(name)}</td></tr>

  <!-- Who and how much -->
  <tr><td style="padding:22px 24px 0">
    <p style="margin:0;font-size:13px;line-height:1.5;font-weight:700;letter-spacing:.04em;color:${C.accent}">${escapeHtml(o.eyebrow)}</p>
    ${o.received ? `<p style="margin:0;font-size:13px;line-height:1.5;color:${C.ink2}">${escapeHtml(o.received)}</p>` : ""}
    <p style="margin:10px 0 0;font-family:${SERIF};font-size:26px;line-height:1.2;font-weight:700;color:${C.ink}">${escapeHtml(o.heading)}</p>
    ${(o.lines || []).filter(Boolean).length ? `<p style="margin:6px 0 0;font-size:15px;line-height:1.5;color:${C.ink2}">${o.lines.filter(Boolean).map(escapeHtml).join("<br>")}</p>` : ""}
    ${o.amount ? `<p style="margin:16px 0 0;font-size:34px;line-height:1.1;font-weight:800;letter-spacing:-.02em;color:${C.ink}">${escapeHtml(o.amount)}${o.amountNote ? `<span style="font-size:15px;font-weight:500;letter-spacing:0;color:${C.ink2}"> ${escapeHtml(o.amountNote)}</span>` : ""}</p>` : ""}
    ${o.underAmount ? `<p style="margin:4px 0 0;font-size:14px;line-height:1.5;color:${C.ink2}">${escapeHtml(o.underAmount)}</p>` : ""}
    ${o.chips ? `<div style="padding-top:12px">${o.chips}</div>` : ""}
  </td></tr>
  ${o.summary ? `<tr><td style="padding:16px 24px 0">${o.summary}</td></tr>` : ""}

  ${(o.flags || []).length ? `<!-- Check first -->
  <tr><td style="padding:16px 24px 0">
    <table ${table} width="100%"><tr>
      <td style="background:${o.flagsCalm ? C.wash : C.warnBg};border:1px solid ${o.flagsCalm ? C.line : C.warnLine};border-radius:12px;padding:14px 16px;color:${o.flagsCalm ? C.ink : C.warnInk};font-size:14px;line-height:1.5">
        <strong style="font-size:15px">${escapeHtml(o.flagsTitle || "Check first")}</strong>
        ${o.flags.map(f => `<p style="margin:4px 0 0">• ${escapeHtml(f)}</p>`).join("")}
      </td>
    </tr></table>
  </td></tr>` : o.flagsOk ? `<tr><td style="padding:16px 24px 0">
    <table ${table} width="100%"><tr><td style="background:${C.okBg};border-radius:12px;padding:12px 16px;color:${C.okInk};font-size:14px;font-weight:600">${escapeHtml(o.flagsOk)}</td></tr></table>
  </td></tr>` : ""}

  ${o.buttons ? `<!-- Reply in one tap -->
  <tr><td style="padding:16px 24px 0"><table ${table}><tr>${o.buttons}</tr></table></td></tr>` : ""}

  ${o.note ? `<!-- In the client's words -->
  <tr><td style="padding:14px 24px 0">
    <table ${table} width="100%"><tr>
      <td style="background:${C.wash};border-left:3px solid ${C.colour};border-radius:0 10px 10px 0;padding:12px 14px;font-size:14px;line-height:1.55;color:${C.ink}">
        <span style="display:block;font-size:12px;font-weight:700;color:${C.ink2};margin-bottom:2px">Client's note</span>${escapeHtml(o.note).replace(/\r\n|\r|\n/g, "<br>")}
      </td>
    </tr></table>
  </td></tr>` : ""}

  ${o.sections}

  <tr><td style="padding:28px 24px 24px;font-size:12px;line-height:1.6;color:${C.ink2}">${escapeHtml(o.footer || "")}</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  return { C, row, section, soft, mark, link, chip, button, page };
}

// The same rows as plain text, for mail apps that prefer it and for search
const strip = s => s.replace(/<br>/g, "; ").replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
export function rowsText(title, rowsHtml) {
  const out = [title.toUpperCase()];
  for (const m of rowsHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) out.push(`${strip(m[1]).trim()}: ${strip(m[2]).trim()}`);
  return out.join("\n");
}
