// functions/_lib/email.ts
// The email Henry gets for each travel application: who it is, how much, whether money has
// arrived, and one tap to reply.
// The look is in email-style.js, shared with the other sites; the blue is this site's icon.
// Has no onRequest handlers, so Pages makes no route for it.

// @ts-ignore: plain JavaScript, the same file in every repo
import { emailStyle, escapeHtml, rowsText } from "./email-style.js";

export interface EmailInput {
  ref: string;                 // the reference the client sees, e.g. TM-261226-3Q9D
  payload: Record<string, any>;
  source: "wizard" | "chat";
  hasSlip: boolean;
  slipName?: string;
  receivedAt?: Date;
}

const { row, section, soft, link, chip, button, page } = emailStyle({ name: "TM Explorer", colour: "#1c4a92" });

const esc = (v: unknown) => (v == null || String(v).trim() === "" ? "—" : escapeHtml(String(v)));
const rm = (n: number) => `${n < 0 ? "−" : ""}RM${rm2(n)}`;
function waNumber(mobile: unknown): string {
  const raw = String(mobile ?? "").trim();
  let d = raw.replace(/\D/g, "").replace(/^00/, "").replace(/^600/, "60");
  if (d.startsWith("0")) d = "6" + d;
  // Autofill can drop the 0 of a Malaysian mobile: 126123540
  else if (!/^(\+|00)/.test(raw) && /^1\d{8,9}$/.test(d)) d = "60" + d;
  return d.length >= 8 ? d : "";
}
function receivedLabel(at: Date) {
  return at.toLocaleString("en-GB", {
    timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true,
  }).replace(/\b(am|pm)\b/i, m => m.toLowerCase());
}

function titleCase(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((word) => {
      if (/^(RM|NRIC|ID|CFAR)$/i.test(word)) return word.toUpperCase();
      if (/^\d/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

const COVERAGE_AREA_LABELS: Record<string, string> = {
  area1: "Area 1 — Asia Pacific",
  area2: "Area 2 — Worldwide excl. USA/Canada",
  area3: "Area 3 — Worldwide incl. USA/Canada",
  domestic: "Domestic (Malaysia)"
};

const PLAN_LABELS: Record<string, string> = {
  basic: "Basic Plan",
  essential: "Essential Plan",
  deluxe: "Deluxe Plan",
  domestic: "Domestic Plan"
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  duitnow: "DuitNow QR",
  tng: "Touch 'n Go",
  bank: "Bank Transfer"
};

const INSURANCE_TYPE_LABELS: Record<string, string> = {
  single: "Single Trip",
  annual: "Annual"
};

const POLICY_TYPE_LABELS: Record<string, string> = {
  individual: "Individual",
  family: "Family",
  group: "Group"
};

const AGE_BAND_LABELS: Record<string, string> = {
  Adult: "Adult",
  Senior: "Senior (71–85)",
  Child: "Child (30 days–23 yrs)"
};

// ISO 3166-1 alpha-2 → country name (subset matching the frontend dropdown)
const COUNTRY_NAMES: Record<string, string> = {
  MY: "Malaysia", SG: "Singapore", BN: "Brunei", KH: "Cambodia", ID: "Indonesia",
  LA: "Laos", MM: "Myanmar", PH: "Philippines", TH: "Thailand", VN: "Vietnam",
  AU: "Australia", CN: "China", HK: "Hong Kong", IN: "India", JP: "Japan",
  KR: "South Korea", NZ: "New Zealand", PK: "Pakistan", TW: "Taiwan",
  CA: "Canada", FR: "France", DE: "Germany", GB: "United Kingdom", US: "United States",
  AE: "United Arab Emirates", SA: "Saudi Arabia", QA: "Qatar", BH: "Bahrain",
  KW: "Kuwait", OM: "Oman", LK: "Sri Lanka", BD: "Bangladesh", NP: "Nepal",
  MO: "Macau", IR: "Iran", IQ: "Iraq", EG: "Egypt", ZA: "South Africa",
  NG: "Nigeria", KE: "Kenya", GH: "Ghana", RU: "Russia", TR: "Turkey",
  IT: "Italy", ES: "Spain", PT: "Portugal", NL: "Netherlands", BE: "Belgium",
  SE: "Sweden", NO: "Norway", DK: "Denmark", FI: "Finland", AT: "Austria",
  CH: "Switzerland", PL: "Poland", OTHER: "Other"
};

// 1106 → "1,106.00"
function rm2(x: number): string {
  const [i, d] = Math.abs(x).toFixed(2).split(".");
  return i.replace(/\B(?=(\d{3})+$)/g, ",") + "." + d;
}

// The form also sends the name it showed, which covers countries this list leaves out
function formatCountry(code: string, shownName = ""): string {
  return COUNTRY_NAMES[code] || shownName.trim() || code;
}

function fmt(map: Record<string, string>, value: string, fallback?: string): string {
  return map[value] || fallback || titleCase(value);
}

/**
 * Format an ID number.
 * Malaysian NRIC (12 digits) → add dashes: 000000-00-0000
 * Everything else (passports, foreign IDs) → return as-is.
 */
function formatIdNumber(value: string, nationality = "MY"): string {
  const trimmed = (value || "").trim();
  if (!trimmed) return "—";
  if (nationality === "MY") {
    const digits = trimmed.replace(/\D/g, "");
    if (digits.length === 12) {
      return `${digits.slice(0, 6)}-${digits.slice(6, 8)}-${digits.slice(8)}`;
    }
  }
  return trimmed;
}

/**
 * Derive DOB from Malaysian NRIC.
 * Only called when nationality is MY and no explicit DOB was submitted.
 */
function dobFromNric(nric: string): string {
  const digits = nric.replace(/\D/g, "");
  if (digits.length < 6) return "";
  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return "";
  const currentYear = new Date().getFullYear() % 100;
  const fullYear = yy > currentYear ? 1900 + yy : 2000 + yy;
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${dd.toString().padStart(2, "0")} ${months[mm - 1]} ${fullYear}`;
}

// ─── WhatsApp messages, ready to send ────────────────────────────────────────
// "16 Jan 2027" → "16/01/2027"
function slashDate(d: unknown): string {
  const m = String(d ?? "").match(/^(\d{1,2}) ([A-Z][a-z]{2})[a-z]* (\d{4})$/);
  const month = m ? ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"].indexOf(m[2]) + 1 : 0;
  return m && month ? `${m[1].padStart(2, "0")}/${String(month).padStart(2, "0")}/${m[3]}` : String(d ?? "").trim();
}
// Henry's own words, confirmed by him in December 2026. Welcome back is for a returning client;
// welcome home is for any single trip, to send on the return date.
export function whatsappMessages(payload: Record<string, any>, name: string): { welcomeBack: string; welcomeHome: string } {
  const p = payload.product, zh = payload.language === "zh", annual = p.insuranceType === "annual";
  const shown = Array.isArray(p.destinationsShown) ? p.destinationsShown : String(p.destinations || "").split(", ");
  const places = shown.map((d: unknown) => String(d).trim().slice(0, 60)).filter(Boolean).slice(0, 10);
  const where = zh ? places.join("、") : places.join(", ").replace(/, ([^,]*)$/, " & $1");
  const from = slashDate(p.departureDate), to = slashDate(p.returnDate);
  const changed = Boolean(String(payload.changes || "").trim());
  if (zh) {
    const trip = annual ? `您的全年旅游保险申请，开始日期为 ${from}` : `您${where ? `前往${where}` : ""}的旅游保险申请，日期为 ${from} 至 ${to}`;
    return {
      welcomeBack: [`👋 Hi ${name}，您好！欢迎回来，谢谢您一直以来的信任与支持。`,
        `我已收到${trip}。${changed ? "我会使用您上次的资料，并按您填写的变更更新。" : "我会使用您上次的资料，您不需要再发给我。"}`,
        "确认付款后，我会把承保单发给您。祝您旅途愉快！"].join("\n\n"),
      welcomeHome: annual ? "" : [`👋 Hi ${name}，您好！欢迎回家，希望您${where ? `在${where}玩得开心` : "旅途愉快"}。`,
        "如果途中发生了什么事，例如航班延误、行李遗失或看医生，请尽早告诉我，因为回国后 30 天内必须通知 Tokio Marine。请保留所有收据和报告的正本。",
        "如果一切顺利，就不用回复了。好好休息！"].join("\n\n"),
    };
  }
  const trip = annual ? `your annual travel insurance application, starting ${from}` : `your travel insurance application for ${where ? `${where}, ` : ""}${from} to ${to}`;
  return {
    welcomeBack: [`👋 Hi ${name}, good day! Welcome back & thank you for your continued trust and support.`,
      `I have received ${trip}. ${changed ? "I will use your details from last time, with the changes you have told me." : "I will use your details from last time, so no need to send them again."}`,
      "Once your payment is confirmed, I will send you the cover note. Have a wonderful trip!"].join("\n\n"),
    welcomeHome: annual ? "" : [`👋 Hi ${name}, good day! Welcome home, hope you had a wonderful trip${where ? ` to ${where}` : ""}.`,
      "If anything happened during the trip, such as a flight delay, lost luggage or a clinic visit, please let me know early. This is because Tokio Marine must be informed within 30 days of your return. Kindly keep all original receipts & reports.",
      "If all went well, no need to reply. Have a good rest!"].join("\n\n"),
  };
}

// ─── The email ──────────────────────────────────────────────────────────────
export function buildEmail(i: EmailInput): { subject: string; html: string; text: string } {
  const { payload, ref, hasSlip } = i;
  const { product, proposer } = payload;
  const travellers: Array<Record<string, string>> = payload.insuredTravellers || [];
  const nominees: Array<Record<string, string | number>> = payload.nominees || [];
  const flights: Array<Record<string, string>> = payload.flights || [];
  const name = String(proposer.name || "Client").trim();
  const planLabel = fmt(PLAN_LABELS, product.selectedPlan);
  const total = rm(Number(payload.quote.total));
  const pax = `${travellers.length} ${travellers.length === 1 ? "traveller" : "travellers"}`;
  const method = fmt(PAYMENT_METHOD_LABELS, payload.paymentMethod);
  const isAnnual = product.insuranceType === "annual";
  const dates = [product.departureDate, product.returnDate].filter(Boolean).join(" to ");
  const received = receivedLabel(i.receivedAt ?? new Date());
  const wa = waNumber(proposer.mobile);
  const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(String(proposer.email ?? "").trim()) ? String(proposer.email).trim() : "";

  const waText = payload.language === "zh"
    ? `Hi ${name}，我是 Henry Lee。我收到了您的 TM Explorer 旅游保险申请 ${ref}（${planLabel}，${total}）。`
    : `Hi ${name}, this is Henry Lee. I've received your TM Explorer travel insurance application ${ref} (${planLabel}, ${total}).`;
  const returning = payload.returning === true;
  const changes = returning ? String(payload.changes || "").trim().slice(0, 1000) : "";
  const { welcomeBack, welcomeHome } = whatsappMessages({ ...payload, changes }, name);
  const waLink = (message: string) => `https://wa.me/${wa}?text=${encodeURIComponent(message)}`;
  // Buttons in one row don't wrap on a phone, so the longer ones get a row each
  const newRow = `</tr></table><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>`;
  const homeDate = String(product.returnDate || "").replace(/ \d{4}$/, "");
  const buttons = [
    wa ? button(waLink(returning ? welcomeBack : waText), returning ? "WhatsApp: welcome back" : "WhatsApp", true) + (returning ? newRow : "") : "",
    wa ? button(`tel:+${wa}`, "Call", false) : "",
    email ? button(`mailto:${email}?subject=${encodeURIComponent(`Your TM Explorer application ${ref}`)}`, "Email", !wa) : "",
    wa && welcomeHome ? newRow + button(waLink(welcomeHome), `WhatsApp: welcome home${homeDate ? ` (${homeDate})` : ""}`, false) : "",
  ].join("");

  // What to look up for a returning client, and anything they said is different
  const fromLast = travellers.filter(t => (t as Record<string, unknown>).fromLastTime === true).map(t => String(t.fullName || "").trim());
  const lookUp = !returning ? [] : [
    `From the last application: nationality, IC / passport and gender for ${fromLast.join(", ")}${proposer.email ? "" : "; email, address and occupation"}. Search your email for the name or mobile number.`,
    changes ? `Changed since last time: ${changes}` : "Nothing marked as changed since last time.",
  ];

  const tripRows = [
    row("Trip type", esc(fmt(INSURANCE_TYPE_LABELS, product.insuranceType))),
    row("Policy type", esc(fmt(POLICY_TYPE_LABELS, product.policyType))),
    row("Coverage area", esc(fmt(COVERAGE_AREA_LABELS, product.coverageArea))),
    // Countries the client tapped or searched on the form (optional; the chat flow has none)
    product.destinations ? row("Destinations", esc(String(product.destinations).slice(0, 300))) : "",
    row(isAnnual ? "Policy start" : "Departure", esc(product.departureDate)),
    row(isAnnual ? "Policy end" : "Return", esc(product.returnDate)),
    payload.language === "zh" ? row("Language", "Applied on the Chinese page") : "",
  ].join("");

  const planRows = [
    row("Plan", esc(planLabel), true),
    ...(payload.quote.items || []).map((item: Record<string, string | number>) => {
      const label = String(item.label || "Item"), value = Number(item.value ?? 0);
      return row(label, label === "Stamp Duty" && value === 0 ? "Waived" : rm(value));
    }),
    row("Total premium", total, true),
  ].join("");

  const paymentRows = [
    row("Method", esc(method)),
    row("Payment slip", hasSlip ? `Attached${i.slipName ? ` ${soft("· " + esc(i.slipName))}` : ""}` : "Not attached"),
  ].join("");

  // Each traveller, then their nominees
  const people: [string, string][] = travellers.flatMap((traveller, index) => {
    const fullName = String(traveller.fullName || "");
    const who = fullName || `Traveller ${index + 1}`;
    const nationality = String(traveller.nationality || "MY");
    // The form shows "—" until a date of birth is known: that's a placeholder, not a date
    const rawDob = String(traveller.dateOfBirth || "").trim();
    const dob = (/\d/.test(rawDob) ? rawDob : "")
      || (nationality === "MY" && traveller.idNumber ? dobFromNric(String(traveller.idNumber)) : "");
    const gender = String(traveller.gender || "").toLowerCase();
    const last = returning && (traveller as Record<string, unknown>).fromLastTime === true;
    const own: [string, string] = [`Traveller ${index + 1}${fullName ? ` · ${fullName}` : ""}`, [
      row("Full name", esc(fullName), true),
      last ? "" : row("Nationality", esc(formatCountry(nationality, String(traveller.nationalityName || "")))),
      row("IC / passport", last ? soft("From last application") : esc(formatIdNumber(String(traveller.idNumber || ""), nationality))),
      row("Date of birth", esc(dob)),
      last ? "" : row("Gender", /^(male|female)$/.test(gender) ? titleCase(gender) : "—"),
      row("Age band", esc(fmt(AGE_BAND_LABELS, String(traveller.ageBand || "")))),
      // Traveller 1 is always the proposer/contact, so there's no separate contact section
      index === 0 ? row("Mobile", wa ? link(`https://wa.me/${wa}`, String(proposer.mobile)) : esc(proposer.mobile)) : "",
      index === 0 ? row("Email", email ? link(`mailto:${email}`, email) : last ? soft("From last application") : esc(proposer.email)) : "",
      traveller.occupation ? row("Occupation", esc(traveller.occupation)) : "",
      traveller.address ? row("Address", esc(traveller.address)) : "",
    ].join("")];
    return [own, ...nominees.filter(n => String(n.travellerIndex) === String(index)).map((n, ni): [string, string] => [`Nominee ${ni + 1} · ${who}`, [
      row("Name", esc(n.name), true),
      row("Relationship", esc(n.relationship)),
      row("IC / passport", esc(n.idNumber)),
      row("Allocation", `${Number(n.share || 0)}%`),
    ].join("")])];
  });

  const flightParts = flights.map((f, n): [string, string] => [`Flight ${n + 1}`, [
    row("Airline and flight no.", esc(f.departureFlightNumber)),
    row("Departure date", esc(f.departureDate)),
    // The form asks for one date per flight, so an arrival date only shows if one was sent
    f.arrivalDate ? row("Arrival date", esc(f.arrivalDate)) : "",
  ].join("")]);

  const parts: [string, string][] = [["Trip", tripRows], ["Plan and premium", planRows], ["Payment", paymentRows], ...people, ...flightParts];
  const slip = hasSlip ? "payment slip attached" : "no payment slip yet";
  const next = hasSlip ? "Next: check the payment slip, then issue the policy." : "Next: get the payment slip from the client before issuing.";

  const subject = [
    i.source === "chat" ? "[Chat]" : "", "TM Explorer", ref, name, returning ? "Returning client" : "", planLabel, total, `${travellers.length} Pax`, product.departureDate || "",
  ].filter(Boolean).join(" · ");

  const html = page({
    title: subject, preheader: `${ref} · ${total} · ${planLabel} · ${pax} · ${slip}`,
    eyebrow: `New application · ${ref}`, received,
    heading: name, lines: [`${planLabel} · ${pax}${i.source === "chat" ? " · Chat submission" : ""}`, dates],
    amount: total, amountNote: isAnnual ? "a year" : "", underAmount: `Paying by ${method}`,
    chips: (returning ? chip("Returning client", true) : "") + chip(hasSlip ? "✓ Payment slip attached" : "No payment slip yet", hasSlip),
    flags: lookUp, flagsCalm: true, flagsTitle: "Returning client",
    buttons,
    sections: parts.map(([title, rows]) => section(title, rows)).join(""),
    footer: `${next} Sent from travel.henrylee.cc.${email ? " Reply to this email to write to the client." : ""}`,
  });

  const text = [
    [`New TM Explorer application ${ref} · ${received}`, name, `${planLabel} · ${pax}${dates ? " · " + dates : ""}`, `${total} · ${method} · ${slip}`, wa ? `WhatsApp: https://wa.me/${wa}` : ""].filter(Boolean).join("\n"),
    ...(lookUp.length ? [["RETURNING CLIENT", ...lookUp].join("\n")] : []),
    ...parts.map(([title, rows]) => rowsText(title, rows)),
    next,
  ].join("\n\n");

  return { subject, html, text };
}
