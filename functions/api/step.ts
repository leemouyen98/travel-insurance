// functions/api/step.ts
// Counts how many visits reach each step of the form, so we can see where people stop.
// Stores only a daily count per step and device type: no names, no IP addresses, no cookies.
// The page reports each step at most once per browser tab (countStep in public/index.html).
//
// To see the numbers: Cloudflare dashboard → Storage & databases → D1 → travel-insurance-stats → Console
//   SELECT step, SUM(visits) AS visits FROM step_visits
//   WHERE day >= date('now', '-30 days') GROUP BY step
//   ORDER BY instr('opened plan details payment submitted failed', step);

interface Env {
  STATS?: D1Database;
}

// In the order a visit moves through the form. "failed" counts visits where pressing Submit
// didn't go through (the form then offers to send the application on WhatsApp instead).
const STEPS = new Set(["opened", "plan", "details", "payment", "submitted", "failed"]);

// Only this site's own pages may report (the live domain, its preview addresses, and local testing)
const ALLOWED_ORIGIN = /^(https:\/\/(travel\.henrylee\.cc|([a-z0-9-]+\.)?travel-insurance-29v\.pages\.dev)|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS step_visits (
  day TEXT NOT NULL,
  step TEXT NOT NULL,
  device TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, step, device)
)`;
let tableReady = false;

function originOf(request: Request): string {
  const origin = request.headers.get("Origin");
  if (origin) return origin;
  const referer = request.headers.get("Referer");
  if (!referer) return "";
  try { return new URL(referer).origin; } catch { return "invalid"; }
}

const done = (status = 204) => new Response(null, { status });

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const origin = originOf(request);
  if (origin && !ALLOWED_ORIGIN.test(origin)) return done(403);

  const ua = request.headers.get("User-Agent") || "";
  if (/bot|crawl|spider|preview|headless/i.test(ua)) return done(); // link previews and crawlers aren't visitors

  let step = "";
  try {
    const body = JSON.parse(await request.text()) as { step?: unknown };
    step = typeof body.step === "string" ? body.step : "";
  } catch { /* not JSON */ }
  if (!STEPS.has(step)) return done(400);

  // Counting must never get in the way of the form, so any failure is ignored
  if (!env.STATS) return done();
  const device = /Mobi|Android|iPhone|iPod/i.test(ua) ? "phone" : "computer";
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); // Malaysia date
  try {
    if (!tableReady) { await env.STATS.prepare(CREATE_TABLE).run(); tableReady = true; }
    await env.STATS.prepare(
      `INSERT INTO step_visits (day, step, device, visits) VALUES (?1, ?2, ?3, 1)
       ON CONFLICT (day, step, device) DO UPDATE SET visits = visits + 1`
    ).bind(day, step, device).run();
  } catch { /* ignore */ }
  return done();
};
