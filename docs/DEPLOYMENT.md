# Deployment

## Option 1: Node server

Requirements: Node.js 22.9+, a persistent writable data folder and HTTPS for public access.

```sh
cp .env.example .env
npm start
```

The server binds port 4173 by default. Configure `PORT`, `HOST`, `DATA_DIR`, and `PUBLIC_ORIGIN` in `.env` as needed. Set `PUBLIC_ORIGIN=https://your-domain.example` behind a trusted reverse proxy. Forward to the Node port; do not expose the internal port directly. Use one process per data directory. The application does not implement TLS itself.

The data directory contains staff notices, the latest GPS sample per device and route assignments; it must survive restarts. Never serve it as a static directory. Keep backups private. No GPS history database is collected.

## Option 2: Docker

```sh
docker compose up --build -d
docker compose logs -f
```

The included Compose configuration binds localhost:4173 and keeps `/data` in a named volume. Add a TLS reverse proxy on the same host. Do not use `docker compose down -v` unless you intend to delete persisted data. Use Docker Compose 2.24+ for the optional env-file setting.

## Option 3: Cloudflare Worker + R2 (no server to run)

Cloudflare runs the whole site, pages and API, as one Worker, with R2 storage for staff notices, GPS reports and bus assignments. You do not run or maintain a server. `wrangler.jsonc` is already set up: it builds the site, uploads `worker/index.js` and connects the R2 bucket `cobytransit-data` as `BUCKET`.

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up) and Node.js 22.9+. Run every command from the project folder (the one with `package.json`). `npx wrangler` downloads Cloudflare's command-line tool the first time.

### First deployment

1. **Sign in to Cloudflare.** This opens your browser; approve the request there.

   ```sh
   npx wrangler login
   ```

2. **Create the storage bucket** (once). In the Cloudflare dashboard you may first need to open **R2** and enable it; the free tier does not charge, but Cloudflare can ask for a payment method.

   ```sh
   npx wrangler r2 bucket create cobytransit-data
   ```

3. **Add the staff-notice key** so staff can publish detours and cancellations, and the "service changes could not be checked" message goes away. Make a long random key, then paste it when asked:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   npx wrangler secret put ADMIN_TOKEN
   ```

   Keep the key in a password manager. Staff enter it at `/staff`. Do not reuse keys from a local `.env`.

4. **Deploy.** This builds the site and uploads it:

   ```sh
   npx wrangler deploy
   ```

   It prints the address, such as `https://cobytransit.<your-subdomain>.workers.dev`. The site is live there over HTTPS.

5. **Check it** using the list under "Verification after deployment" below. `/api/alerts` should now report `"configured":true`.

### Later: live buses

When SCPT approves real GPS, add one key per device and a dispatcher key the same way. The formats are in [Live tracking](LIVE_TRACKING.md).

```sh
npx wrangler secret put GPS_DEVICES_JSON
npx wrangler secret put DISPATCH_TOKEN
```

Secrets take effect immediately; no redeploy is needed. For an agency feed instead of devices, set `SCPT_VEHICLES_URL` (and `SCPT_VEHICLES_TOKEN` and `SCPT_ROUTE_MAP` if needed) the same way. For traffic, set `TOMTOM_API_KEY`. Never put any of these in `wrangler.jsonc`, Git, screenshots or issues.

### Updating the site

Pull or merge the changes, then deploy again. The build runs automatically.

```sh
git pull
npx wrangler deploy
```

Schedule data is updated through reviewed Git changes and a redeploy. Do not set `UPDATES_ENABLED` on a public Worker: that maintenance route relies on an owner-only host and must stay off here.

### Your own domain (optional)

Add the domain to Cloudflare (it must use Cloudflare's DNS), then open **Workers & Pages → cobytransit → Settings → Domains & Routes → Add → Custom domain**. Cloudflare issues the HTTPS certificate. Keep the `workers.dev` address on or turn it off with `"workers_dev": false`.

### Free-plan limits

These are Cloudflare's limits as of this writing; check their current pricing pages before relying on them.

- **Requests:** the Workers free plan allows about 100,000 requests a day, and every page file and API call counts. One page load is about 25 requests. An open map makes about 2 a minute when no bus is live and about 12 a minute while one is (bus checks every 6 seconds, plus traffic and notices). That is roughly 128 hours of people watching live buses each day. If you go over, requests fail until the next day; the $5/month paid plan raises the limit.
- **Size and CPU:** the built Worker is about 0.5 MB compressed, within the 3 MB free limit. Free Workers get about 10 ms of CPU per request, enough for this site's requests.
- **R2:** the free tier includes 10 GB of storage and millions of reads and writes a month. One GPS device sending every 10 seconds makes about 260,000 writes a month.

### Not turned on yet

The site still tells search engines not to list it (`web/robots.txt` and the `noindex` tag in `web/index.html`). Remove both when you are ready to launch publicly.

## Existing ChatGPT Site

The owner's hosted Site has a separate `.openai/hosting.json`, R2 bucket and access policy. This GitHub repository intentionally excludes that account-specific identity. Updating GitHub does not automatically update the Site; the same reviewed source must also be built and published there. Preserve its existing audience. A private Site's sign-in gate also applies to GPS uploads: external devices require an authorized integration or a separately deployed endpoint accessible to the devices.

## Verification after deployment

1. Open `/` and verify route selection, timetable and a direct trip.
2. Check `/api/status` and `/api/vehicles`. With no device configuration, the latter returns `configured: false` and no vehicles.
3. Configure test credentials and follow the complete GPS smoke test in [Live tracking](LIVE_TRACKING.md).
4. Restart the server (on Cloudflare, deploy again); assignments and accepted positions must persist.
5. Check HTTPS, response security headers and that `/api/operations` rejects missing/incorrect tokens.

There is no paid-service account provisioning, DNS change, or agency GPS contract bundled with the repository. For more than 100 devices or many concurrent viewers, add an agency-scale ingestion/queue architecture and load tests before expanding this deployment.
