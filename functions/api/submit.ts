// functions/api/submit.ts
// Cloudflare Pages Function — handles form submission and Resend email delivery
// (the email itself is built in ../_lib/email.ts)

import { buildEmail } from "../_lib/email.ts";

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
    const ref = makeRef();
    const email = buildEmail({ ref, payload, source, hasSlip, slipName: attachments[0]?.filename });

    // ── Send via Resend ─────────────────────────────────────────────────────
    const resendPayload: Record<string, unknown> = {
      from: env.FROM_EMAIL,
      to: [env.NOTIFICATION_EMAIL],
      subject: email.subject,
      html: email.html,
      text: email.text,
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
