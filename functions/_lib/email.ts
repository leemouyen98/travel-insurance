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
  let d = String(mobile ?? "").replace(/\D/g, "");
  if (d.startsWith("0")) d = "6" + d;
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
  const buttons = [
    wa ? button(`https://wa.me/${wa}?text=${encodeURIComponent(waText)}`, "WhatsApp", true) : "",
    wa ? button(`tel:+${wa}`, "Call", false) : "",
    email ? button(`mailto:${email}?subject=${encodeURIComponent(`Your TM Explorer application ${ref}`)}`, "Email", !wa) : "",
  ].join("");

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
    const own: [string, string] = [`Traveller ${index + 1}${fullName ? ` · ${fullName}` : ""}`, [
      row("Full name", esc(fullName), true),
      row("Nationality", esc(formatCountry(nationality, String(traveller.nationalityName || "")))),
      row("IC / passport", esc(formatIdNumber(String(traveller.idNumber || ""), nationality))),
      row("Date of birth", esc(dob)),
      row("Gender", /^(male|female)$/.test(gender) ? titleCase(gender) : "—"),
      row("Age band", esc(fmt(AGE_BAND_LABELS, String(traveller.ageBand || "")))),
      // Traveller 1 is always the proposer/contact, so there's no separate contact section
      index === 0 ? row("Mobile", wa ? link(`https://wa.me/${wa}`, String(proposer.mobile)) : esc(proposer.mobile)) : "",
      index === 0 ? row("Email", email ? link(`mailto:${email}`, email) : esc(proposer.email)) : "",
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
    i.source === "chat" ? "[Chat]" : "", "TM Explorer", ref, name, planLabel, total, `${travellers.length} Pax`, product.departureDate || "",
  ].filter(Boolean).join(" · ");

  const html = page({
    title: subject, preheader: `${ref} · ${total} · ${planLabel} · ${pax} · ${slip}`,
    eyebrow: `New application · ${ref}`, received,
    heading: name, lines: [`${planLabel} · ${pax}${i.source === "chat" ? " · Chat submission" : ""}`, dates],
    amount: total, amountNote: isAnnual ? "a year" : "", underAmount: `Paying by ${method}`,
    chips: chip(hasSlip ? "✓ Payment slip attached" : "No payment slip yet", hasSlip),
    buttons,
    sections: parts.map(([title, rows]) => section(title, rows)).join(""),
    footer: `${next} Sent from travel.henrylee.cc.${email ? " Reply to this email to write to the client." : ""}`,
  });

  const text = [
    [`New TM Explorer application ${ref} · ${received}`, name, `${planLabel} · ${pax}${dates ? " · " + dates : ""}`, `${total} · ${method} · ${slip}`, wa ? `WhatsApp: https://wa.me/${wa}` : ""].filter(Boolean).join("\n"),
    ...parts.map(([title, rows]) => rowsText(title, rows)),
    next,
  ].join("\n\n");

  return { subject, html, text };
}
