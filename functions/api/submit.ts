// functions/api/submit.ts
// Cloudflare Pages Function — handles form submission and Resend email delivery

interface Env {
  RESEND_API_KEY: string;
  NOTIFICATION_EMAIL: string;
  FROM_EMAIL: string;
  TURNSTILE_SECRET: string;
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders }
  });
}

// A short reference shown to the client on the success screen and to Henry in the email
// subject, so a WhatsApp message or a bank transfer can be matched to its application.
// Today's date in Malaysia time, then 4 characters that can't be misread (no 0/O or 1/I/L).
function makeRef(now = new Date()) {
  const ymd = new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(2, 10).replace(/-/g, "");
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const code = [...crypto.getRandomValues(new Uint8Array(4))].map(b => alphabet[b % alphabet.length]).join("");
  return `TM-${ymd}-${code}`;
}

// Matches the "Max 5MB" / "JPG, PNG or PDF" hint shown in the upload widget on both
// frontends — enforced here too, since a direct POST can otherwise skip the browser check.
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"
]);

// Converts in chunks rather than one String.fromCharCode call per byte, which is both
// slow and, on a large file, at risk of blowing the call stack.
function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 8192;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE));
  }
  return btoa(binary);
}

// ─── Turnstile ──────────────────────────────────────────────────────────────
// Same widget, same action, embedded at the submit step on both the wizard
// and the chat flow. Both hostnames it's registered for are listed here.
const TURNSTILE_ACTION = "submit_application";
const ALLOWED_TURNSTILE_HOSTNAMES = new Set(["travel.henrylee.cc", "localhost", "127.0.0.1"]);

async function verifyTurnstile(token: unknown, secret: string, remoteip: string): Promise<boolean> {
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return false;
  let result: any;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ secret, response: token, remoteip }),
    });
    if (!r.ok) return false;
    result = await r.json();
  } catch {
    // Network error or non-JSON response from siteverify — fail closed.
    return false;
  }
  return (
    result?.success === true &&
    result?.action === TURNSTILE_ACTION &&
    ALLOWED_TURNSTILE_HOSTNAMES.has(result?.hostname)
  );
}

// ─── Formatters ───────────────────────────────────────────────────────────────

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

// ─── Email template helpers ───────────────────────────────────────────────────

function row(label: string, value: string) {
  return `
    <tr>
      <td style="padding:7px 0;color:#5b6a7f;vertical-align:top;width:38%;font-size:14px">${escapeHtml(label)}</td>
      <td style="padding:7px 0;color:#132941;font-weight:600;vertical-align:top;font-size:14px">${escapeHtml(value)}</td>
    </tr>
  `;
}

function sectionHeader(title: string) {
  return `
    <tr>
      <td colspan="2" style="padding:20px 0 6px;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:0.12em;color:#0f6da8;border-bottom:2px solid #dce8f5">
        ${escapeHtml(title)}
      </td>
    </tr>
    <tr><td colspan="2" style="height:6px"></td></tr>
  `;
}

function emailWrapper(subject: string, body: string) {
  return `
    <div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;background:#ffffff;color:#132941;font-size:15px;line-height:1.5;padding:0 0 32px">

      <!-- Header bar -->
      <div style="background:#08254d;padding:18px 24px;margin-bottom:24px">
        <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#c9953a">
          Tokio Marine Explorer
        </div>
        <div style="font-size:18px;font-weight:700;color:#ffffff;margin-top:4px">
          ${escapeHtml(subject)}
        </div>
      </div>

      <div style="padding:0 24px">
        <table width="100%" cellpadding="0" cellspacing="0">
          ${body}
        </table>
      </div>

    </div>
  `;
}

// ─── Request handlers ─────────────────────────────────────────────────────────

export const onRequestOptions = async () =>
  new Response(null, { status: 204, headers: corsHeaders });

// What the client sees when the fault is ours (email service down, a missing setting, a bug).
// The technical detail goes to the Cloudflare logs instead of the client's screen, and the
// form offers to send the application to Henry on WhatsApp.
const SERVER_FAULT = "Sorry, your application didn't go through. The problem is on our side, not anything you did.";

// Errors the client can put right carry a code as well, so the Chinese page can say them in Chinese.

// Sends the notification email. A network error, a timeout, a rate limit or a Resend server
// error gets one more try a moment later. Both tries carry the same idempotency key (the
// reference), so if the first one did send and only its reply was lost, Henry still gets
// one email, not two.
async function sendEmail(payload: Record<string, unknown>, apiKey: string, idempotencyKey: string) {
  let last = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt > 1) await new Promise(r => setTimeout(r, 800));
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify(payload)
      });
      if (res.ok) return { ok: true as const };
      last = `HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`;
      if (res.status !== 429 && res.status < 500) break;
    } catch (error) {
      last = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    }
  }
  return { ok: false as const, detail: last };
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.RESEND_API_KEY || !env.NOTIFICATION_EMAIL || !env.FROM_EMAIL || !env.TURNSTILE_SECRET) {
    console.error("submit: missing RESEND_API_KEY, NOTIFICATION_EMAIL, FROM_EMAIL or TURNSTILE_SECRET");
    return json({ error: SERVER_FAULT }, 500);
  }

  try {
    const formData = await request.formData();

    const turnstileOk = await verifyTurnstile(
      formData.get("cf-turnstile-response"),
      env.TURNSTILE_SECRET,
      request.headers.get("CF-Connecting-IP") || ""
    );
    if (!turnstileOk) {
      return json({ error: "The security check did not go through. Please complete it again and press Submit." }, 403);
    }

    const submissionText = formData.get("submission");

    if (typeof submissionText !== "string") {
      return json({ error: "Submission payload is required." }, 400);
    }

    const payload = JSON.parse(submissionText);

    // Validate: the payload must have the shape both frontends (wizard + chat) produce.
    if (!payload.product || !payload.quote || !payload.proposer) {
      return json({ error: "Submission payload is missing required fields." }, 400);
    }

    // Validate: every traveller must have a name
    const travellersRaw: Array<Record<string, string>> = payload.insuredTravellers || [];
    if (travellersRaw.length === 0) {
      return json({ error: "At least one traveller is required." }, 400);
    }
    const missingNames = travellersRaw.filter(t => !String(t.fullName || "").trim());
    if (missingNames.length > 0) {
      return json(
        { error: `Full name is required for all travellers. ${missingNames.length} traveller(s) missing.`, code: "names" },
        400
      );
    }

    // Which frontend this came from — the wizard (default) or the conversational chat flow.
    const source = payload.source === "chat" ? "chat" : "wizard";

    // ── Payment slip attachment ─────────────────────────────────────────────
    const attachment = formData.get("paymentSlip");
    let attachments: Array<{ filename: string; content: string }> = [];
    if (attachment instanceof File) {
      if (attachment.size > MAX_ATTACHMENT_BYTES) {
        return json({ error: "Payment slip is too large. Please upload a file under 5MB.", code: "slip-size" }, 400);
      }
      if (!attachment.type || !ALLOWED_ATTACHMENT_TYPES.has(attachment.type)) {
        return json({ error: "Payment slip must be a JPG, PNG or PDF file.", code: "slip-type" }, 400);
      }
      const buffer = await attachment.arrayBuffer();
      attachments = [{ filename: attachment.name, content: bytesToBase64(new Uint8Array(buffer)) }];
    }

    const hasSlip = attachments.length > 0;
    const totalPax = travellersRaw.length;
    const ref = makeRef();
    const planLabel = fmt(PLAN_LABELS, payload.product.selectedPlan);
    const totalFormatted = `RM ${rm2(Number(payload.quote.total))}`;

    // ── Trip ───────────────────────────────────────────────────────────────
    const isAnnual = payload.product.insuranceType === "annual";
    const tripRows = [
      row("Reference",     ref),
      payload.language === "zh" ? row("Language", "Applied on the Chinese page") : "",
      row("Trip Type",     fmt(INSURANCE_TYPE_LABELS, payload.product.insuranceType)),
      row("Policy Type",   fmt(POLICY_TYPE_LABELS, payload.product.policyType)),
      row("Coverage Area", fmt(COVERAGE_AREA_LABELS, payload.product.coverageArea)),
      // Countries the client tapped or searched on the form (optional; the chat flow has none)
      payload.product.destinations ? row("Destinations", String(payload.product.destinations).slice(0, 300)) : "",
      isAnnual
        ? row("Policy Start", String(payload.product.departureDate || "—"))
        : row("Departure",    String(payload.product.departureDate || "—")),
      isAnnual
        ? row("Policy End",   String(payload.product.returnDate    || "—"))
        : row("Return",       String(payload.product.returnDate    || "—")),
    ].join("");

    // ── Plan & premium ─────────────────────────────────────────────────────
    const planRows = [
      row("Plan",          planLabel),
      row("Total Premium", totalFormatted),
    ].join("");

    const quoteBreakdownRows = (payload.quote.items || [])
      .map((item: Record<string, string | number>) => {
        const label = String(item.label || "Item");
        const value = Number(item.value ?? 0);
        let displayValue: string;
        if (label === "Stamp Duty" && value === 0) {
          displayValue = "Waived";
        } else if (value < 0) {
          displayValue = `−RM ${rm2(value)}`;
        } else {
          displayValue = `RM ${rm2(value)}`;
        }
        return `
          <tr>
            <td style="padding:5px 0 5px 16px;color:#5b6a7f;vertical-align:top;width:38%;font-size:13px">${escapeHtml(label)}</td>
            <td style="padding:5px 0;color:${value < 0 ? "#0a8a4a" : "#132941"};font-weight:500;vertical-align:top;font-size:13px">${escapeHtml(displayValue)}</td>
          </tr>
        `;
      })
      .join("");

    // ── Payment ────────────────────────────────────────────────────────────
    const paymentRows = [
      row("Method", fmt(PAYMENT_METHOD_LABELS, payload.paymentMethod)),
      row("Slip",   hasSlip ? "✓ Attached" : "Not provided"),
    ].join("");

    // ── Travellers (each with their nominees) ───────────────────────────────
    const allNominees: Array<Record<string, string | number>> = payload.nominees || [];

    const travellerRows = (payload.insuredTravellers as Array<Record<string, string>>)
      .map((traveller, index) => {
        const displayName = String(traveller.fullName || "");
        const nationality  = String(traveller.nationality || "MY");
        const idFormatted  = formatIdNumber(String(traveller.idNumber || ""), nationality);
        // The form shows "—" until a date of birth is known: that's a placeholder, not a date
        const rawDob = String(traveller.dateOfBirth || "").trim();
        const submittedDob = /\d/.test(rawDob) ? rawDob : "";
        const dob = submittedDob || (nationality === "MY" && traveller.idNumber
          ? dobFromNric(String(traveller.idNumber))
          : "");

        const travellerNominees = allNominees.filter(
          n => String(n.travellerIndex) === String(index)
        );
        const nomineeBlock = travellerNominees.map((nominee, ni) => `
          ${sectionHeader(`Nominee ${ni + 1} — ${displayName || `Traveller ${index + 1}`}`)}
          ${[
            row("Name",            String(nominee.name         || "—")),
            row("Relationship",    String(nominee.relationship || "—")),
            row("NRIC / Passport", String(nominee.idNumber     || "—")),
            row("Allocation",      `${Number(nominee.share || 0)}%`),
          ].join("")}
        `).join("");

        const genderRaw = String(traveller.gender || "").toLowerCase();
        const genderDisplay = /^(male|female)$/.test(genderRaw) ? titleCase(genderRaw) : "—";

        return `
          ${sectionHeader(`Traveller ${index + 1}${displayName ? ` — ${displayName}` : ""}`)}
          ${[
            row("Full Name",       displayName || "—"),
            row("Nationality",     formatCountry(nationality, String(traveller.nationalityName || ""))),
            row("NRIC / Passport", idFormatted),
            row("Date of Birth",   dob || "—"),
            row("Gender",          genderDisplay),
            row("Age Band",        fmt(AGE_BAND_LABELS, String(traveller.ageBand || ""))),
            // Traveller 1 is always the proposer/contact — no separate contact section needed.
            ...(index === 0
              ? [
                  row("Mobile", String(payload.proposer.mobile || "—")),
                  row("Email",  String(payload.proposer.email  || "—")),
                ]
              : []),
            ...(traveller.occupation ? [row("Occupation", String(traveller.occupation))] : []),
            ...(traveller.address    ? [row("Address",    String(traveller.address))]    : []),
          ].join("")}
          ${nomineeBlock}
        `;
      })
      .join("");

    // ── Flights ────────────────────────────────────────────────────────────
    const flightRows = (payload.flights || [] as Array<Record<string, string>>)
      .map((flight: Record<string, string>, index: number) => `
        ${sectionHeader(`Flight ${index + 1}`)}
        ${[
          row("Airline & Flight No.", String(flight.departureFlightNumber || "—")),
          row("Departure Date",       String(flight.departureDate         || "—")),
          // The form asks for one date per flight, so an arrival date only shows if one was sent
          ...(flight.arrivalDate ? [row("Arrival Date", String(flight.arrivalDate))] : []),
        ].join("")}
      `)
      .join("");

    const hasFlights = (payload.flights || []).length > 0;

    // ── Assemble email ─────────────────────────────────────────────────────
    const emailBody = `
      <!-- Hero row: name + premium -->
      <tr>
        <td colspan="2" style="padding:0 0 4px;font-size:22px;font-weight:800;color:#08254d;letter-spacing:-0.02em">
          ${escapeHtml(payload.proposer.name || "Client")}
        </td>
      </tr>
      <tr>
        <td colspan="2" style="font-size:13px;color:#5b6a7f;padding-bottom:8px">
          ${escapeHtml(planLabel)} &nbsp;&middot;&nbsp; ${escapeHtml(fmt(PAYMENT_METHOD_LABELS, payload.paymentMethod))} &nbsp;&middot;&nbsp; ${totalPax} pax
          ${source === "chat" ? `&nbsp;&middot;&nbsp; <span style="color:#0f6da8;font-weight:700">Chat submission</span>` : ""}
        </td>
      </tr>
      <tr>
        <td colspan="2" style="padding:6px 0 24px;font-size:34px;font-weight:800;color:#0f6da8;letter-spacing:-0.03em;border-bottom:3px solid #08254d">
          ${escapeHtml(totalFormatted)}
        </td>
      </tr>

      ${sectionHeader("Trip")}
      ${tripRows}

      ${sectionHeader("Plan & Premium")}
      ${planRows}
      ${quoteBreakdownRows}

      ${sectionHeader("Payment")}
      ${paymentRows}

      ${travellerRows}

      ${hasFlights ? flightRows : ""}

      <!-- Action prompt -->
      <tr>
        <td colspan="2" style="padding-top:28px">
          ${((): string => {
            const name   = escapeHtml(payload.proposer.name || "Client");
            const plan   = escapeHtml(planLabel);
            const total  = escapeHtml(totalFormatted);

            if (hasSlip) {
              return `
                <div style="background:#f0faf5;border:1px solid #b7e4cc;border-radius:10px;padding:14px 18px">
                  <div style="font-size:13px;font-weight:700;color:#0a5c30;margin-bottom:2px">Receipt Attached — Issue Policy</div>
                  <div style="font-size:13px;color:#0a5c30">
                    <strong>${name}</strong> — <strong>${plan}</strong> ${total}. Receipt attached. Verify and issue.
                  </div>
                </div>`;
            }
            return `
              <div style="background:#fef3ec;border:1px solid #f0b880;border-radius:10px;padding:14px 18px">
                <div style="font-size:13px;font-weight:700;color:#7a3800;margin-bottom:2px">Awaiting Receipt</div>
                <div style="font-size:13px;color:#7a3800">
                  <strong>${name}</strong> — <strong>${plan}</strong> ${total}. No receipt uploaded. Chase client before issuing.
                </div>
              </div>`;
          })()}
        </td>
      </tr>
    `;

    const html = emailWrapper(`New Application ${ref} — ${planLabel}`, emailBody);

    const subject = [
      source === "chat" ? "[Chat]" : "",
      "TM Explorer",
      ref,
      payload.proposer.name || "Client",
      planLabel,
      totalFormatted,
      `${totalPax} Pax`,
      payload.product.departureDate || ""
    ].filter(Boolean).join(" · ");

    // ── Send via Resend ─────────────────────────────────────────────────────
    const resendPayload: Record<string, unknown> = {
      from: env.FROM_EMAIL,
      to: [env.NOTIFICATION_EMAIL],
      subject,
      html,
      attachments
    };

    if (payload.proposer.email) {
      resendPayload.reply_to = payload.proposer.email;
    }

    const sent = await sendEmail(resendPayload, env.RESEND_API_KEY, ref);
    if (!sent.ok) {
      console.error(`submit: email for ${ref} not sent: ${sent.detail}`);
      return json({ error: SERVER_FAULT }, 502);
    }

    return json({ ok: true, ref });

  } catch (error) {
    console.error("submit: unexpected error:", error);
    return json({ error: SERVER_FAULT }, 500);
  }
};
