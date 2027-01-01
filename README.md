# Site dashboard

One private page showing visits and leads for every site. A Cloudflare Worker reads Google Analytics (GA4) each hour,
keeps the history in a D1 database, and only answers people signed in through Cloudflare Access.

- `src/sites.ts`: the sites, their colors, and which GA4 events count as a lead, a started contact or a sale.
- `src/ga4.ts`: reads GA4. `src/access.ts`: checks the sign-in. `src/index.ts`: hourly update, report, routes.
- `public/`: the page. No framework, no build step.

    npm install
    npm test            # the real Worker code against stand-ins for Google, Access and D1
    npm run preview     # the page with made-up numbers at http://localhost:8788

## Rules the tests protect

1. No valid Access pass, no response, on every path. Blank Access settings mean locked.
2. Period totals equal the sum of the daily chart. Today is shown separately and never compared.
3. Leads, started contacts and sales are counted apart, and repeat updates never double them.
4. One site failing never changes another site's numbers and never erases its own.

## Setup

1. Cloudflare: Workers, Create, connect this repo. Build command empty, deploy command `npx wrangler deploy`.
2. Worker settings, Domains and Routes, workers.dev: turn on Cloudflare Access. Put the team domain
   (`something.cloudflareaccess.com`) and the application audience (AUD) tag in `wrangler.jsonc` under `vars`.
3. Google Cloud: enable the Google Analytics Data API and Admin API, create a service account, download its JSON key.
4. GA4, Admin, Property access management: add the service account's email as Viewer on each property.
5. Worker settings, Variables and Secrets: add secret `GA4_SERVICE_ACCOUNT` with the whole JSON file as its value.

Forty North's entry has a blank measurement ID until its GA4 property exists: fill it in, then do step 4. Its website and
estimate tool send `estimate_started`, `estimate_viewed`, `estimate_by_hand` and `generate_lead`, and never an address.

To add a site, add it to `src/sites.ts` and repeat step 4 for its property.

## Form receiver

`forms/` is a second, public Worker (`site-forms`) that takes contact forms from the sites listed in `forms/src/index.ts`,
saves each one to the `leads` table and emails it. Deploy it from this repo with root directory `/` and deploy command
`npx wrangler deploy -c forms/wrangler.jsonc`. It must stay public: do not put Cloudflare Access in front of it.


## Social accounts

Listed in `SOCIAL` in `src/sites.ts`. Facebook and Instagram are read from Meta every three hours with one
secret per business, `META_TOKEN` for Pearl Street and `META_TOKEN_FORTYNORTH` for Forty North (each a system user key
that can see only that page, entered in the Cloudflare dashboard; see `META_PAGES`). LinkedIn comes from its export
files, read in the browser by `public/linkedin.js` and saved through `POST /api/social`. `public/vendor/xlsx.js` is SheetJS
0.18.5 (Apache-2.0), used only to open those files; do not open spreadsheets from strangers with it.
