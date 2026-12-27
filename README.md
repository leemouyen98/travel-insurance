# Travel Insurance Intake

Static Cloudflare Pages site for Henry Lee's Tokio Marine Explorer clients. The experience is built around a fast quote-first flow: compare plans, get the payable amount instantly, and submit details online.

## Structure

Only `public/` is published as the website (`pages_build_output_dir` in `wrangler.toml`). Everything else at the project root is project files and is never served. To serve a new file, put it in `public/`.

- `public/index.html`: the entire client-facing app — markup, styles, and quote/form logic all live inline in this one file.
- `public/faq.html`: the plans & FAQ page, styled by `public/assets/page.css`.
- `public/zh/index.html` and `public/zh/faq.html`: the Chinese pages, built from the two above. Don't edit them; see "Chinese pages".
- `public/404.html`: the "not found" page for any unknown address.
- `public/_redirects`: sends retired `/chat` links to `/`, and serves the form at each step's address (`/plan`, `/details`, `/payment`, `/done`, and the same under `/zh`).
- `public/robots.txt`, `public/sitemap.xml`, `public/llms.txt`: for search engines and AI assistants.
- `public/assets/`: images, the Explorer brochure and FAQ PDFs, and the Tokio Marine Assistance contact card linked from the pages.
- `public/favicon.svg`, `public/apple-touch-icon.png`, `public/duitnow-qr.png`: icons and the DuitNow payment QR.
- `functions/api/submit.ts`: Cloudflare Pages Function that forwards submissions to Resend (emails Henry only — clients get no confirmation email, only the in-page summary and success screen).
- `functions/api/step.ts`: counts how many visits reach each step of the form (D1 binding `STATS`). Pages Functions must stay in `functions/` at the project root, not inside `public/`.
- `wrangler.toml`: Cloudflare Pages configuration: build output directory and D1 binding.
- `package.json`: local dev and typecheck scripts.
- `.dev.vars.example`: local environment variable template.

## What is implemented

- Premium landing page with plan showcase and preselection
- Single trip and annual quoting flow
- Direct Domestic / Area 1 / Area 2 / Area 3 coverage-area selection (client picks the area directly — no destination lookup)
- Explorer brochure pricing
- Individual, family (including children), and group policy rules
- 5% group discount logic
- 180-day maximum trip length enforced on the date pickers
- Dynamic insured traveller cards based on traveller count, including children under a Family plan
- Optional flight, bank, and nominee sections
- Application, health/eligibility, and PDPA consent declarations required before submission
- Payment method selection (DuitNow QR, Touch 'n Go, Bank Transfer) with payment slip upload — no card/Billplz payment
- "Returning client? Use my last details" on the details step: name, date of birth and mobile only. Nothing is looked up online; the email tells Henry what to take from the last application
- Two ready-written WhatsApp messages in Henry's email (`whatsappMessages` in `functions/_lib/email.ts`): welcome back, and welcome home for single trips
- Post-submission success screen with the Tokio Marine Travel Assistance emergency hotline and a reminder to keep claim documents
- Resend email delivery through a Cloudflare Pages Function

## Environment variables

Set these in Cloudflare Pages:

- `RESEND_API_KEY`
- `NOTIFICATION_EMAIL`
- `FROM_EMAIL`

Example:

- `NOTIFICATION_EMAIL=you@yourdomain.com`
- `FROM_EMAIL=Travel Insurance <noreply@yourdomain.com>`

`FROM_EMAIL` must use a sender domain verified in Resend.

## Deploy

1. Push this repo to GitHub.
2. Create a Cloudflare Pages project from the repo.
3. Framework preset: `None`
4. Build command: leave empty
5. Build output directory: `public` (`wrangler.toml` sets this too)
6. Root directory: leave empty
7. Add the environment variables above.
8. Redeploy.

## Local preview

Install dependencies first:

```bash
npm install
```

For full local Pages emulation:

```bash
cp .dev.vars.example .dev.vars
npm run dev
```

Wrangler will serve the static site and the `functions/` endpoint together.

If you only want the frontend, any static server also works:

```bash
python3 -m http.server 8788 --directory public
```

Then open [http://localhost:8788](http://localhost:8788).

## Chinese pages

The Chinese form is at `/zh/` and the Chinese FAQ at `/zh/faq`. After any change to `public/index.html` or `public/faq.html`, build them again:

```bash
npm run zh
```

- Fixed words on the form are in `tools/zh-words.mjs`, the FAQ in `tools/zh-faq.mjs`, country names in `tools/zh-places.mjs`.
- Words the form's script shows sit beside the English in `public/index.html`, as `say('English','中文')`.
- The build stops with a message if an English text changed or a new one has no Chinese yet. Prices come from the English pages, so they always match.
- The email to Henry stays in English, with a line saying the client used the Chinese page.
- `public/assets/og-travel-zh.jpg` is the picture WhatsApp shows for a Chinese link. It carries the "from RM58" price.

## Price checks

Run before every push that touches a price, `public/index.html`, `public/faq.html` or `functions/api/submit.ts`:

```bash
npm test
```

`tests/prices.test.mjs` compares the page, the FAQ, `llms.txt` and the email to Henry with Tokio Marine's
brochure (`public/assets/Explorer.pdf`, a picture, so its prices are typed into the test). If Tokio Marine
changes its prices, change the test's tables first: the failures then list every place to update.

`tests/details.test.mjs` checks that nobody reaches payment with a required detail missing, or an age the price doesn't fit. `tests/returning.test.mjs` checks the email and WhatsApp messages for returning clients.

For function typechecking:

```bash
npm run check
```

## Notes

- The live flow is a 4-step intake: `Trip`, `Plan`, `Details`, and `Pay`.
- Everything — HTML, CSS, and JS — lives inline in `public/index.html`. There is no separate `app.js`/`app.css`/`i18n.js` build; if you're editing behavior or styling, edit `public/index.html` directly.
- `functions/api/submit.ts` handles the Resend email delivery from Cloudflare Pages Functions.
- Copy `.dev.vars.example` to `.dev.vars` for local development, but do not commit `.dev.vars`.
