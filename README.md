<div align="center">

# Outlook Mail Hub

![Outlook Mail Hub](docs/social-preview.png)

**Bulk Outlook mailbox management on Cloudflare — one-click, single-file Worker, or Pages upload.**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/clouddrive-code/outlook-mail-hub)

[![CI](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/ci.yml)
[![Release builds](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/release.yml/badge.svg)](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/release.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](./LICENSE)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%7C%20Pages%20%7C%20D1-F38020?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Hono](https://img.shields.io/badge/Hono-4-E36002?logo=hono&logoColor=white)](https://hono.dev/)

[中文文档](./README.zh-CN.md) · [External API](./docs/API.md) · [Releases](https://github.com/clouddrive-code/outlook-mail-hub/releases)

</div>

Outlook Mail Hub is a self-hosted console for managing many Outlook / Microsoft mailboxes from a single Cloudflare deployment. Import accounts in bulk, read mail through Microsoft Graph, hand out login-free code-receiving links, keep refresh tokens rotating automatically, and optionally split mailboxes across multiple users — all behind a black & white minimal interface that stays fast on the Cloudflare free tier.

## Screenshots

| Dashboard | Workbench & Code Radar |
|---|---|
| ![Dashboard](docs/dashboard-real.png) | ![Accounts](docs/accounts.png) |
| ![Workbench](docs/workbench-real.png) | ![Settings](docs/settings.png) |

## Highlights

> Latest release: **v1.2.0** — professional minimal UI with status colors, merged mail workbench, performance optimized (-25% bundle), real screenshots.


| Area | What you get |
|---|---|
| **Accounts** | Bulk import (`email----password----client_id----refresh_token`), export, groups, tags, batch enable / disable / move / delete, delete-all-abnormal, per-account health with failure reason and last-sync time |
| **Mail workbench** | Three-column layout (accounts \| mail list \| reader) at `/workbench.html`, inbox / junk / deleted / aggregate folders, search, pagination, sandboxed HTML reading, attachments, batch delete |
| **Code radar** | Verification codes are extracted from subjects and bodies automatically and shown as one-click-copy chips in the list, reader, and share pages |
| **Share links** | Per-mailbox login-free links showing the latest code and recent mail; batch generate / copy; only token hashes are stored |
| **Token rotation** | Cron-driven refresh with rotated refresh-token write-back (compare-and-swap), subrequest budgeting for the free plan, rotation-progress stats, automatic slowdown after the first full cycle (Worker only) |
| **Graph resilience** | Scope fallback `Mail.ReadWrite → Mail.Read`, retries on throttling / transient errors, permanent vs. transient failure classification with visible reasons |
| **Multi-user** | Optional registration / login with stateless SVG captcha, `admin` / `user` roles, per-user mailbox ownership; legacy single-admin password login keeps working |
| **Extras** | Temp-email integration (GPTMail), Telegram new-mail push, external API-key endpoints, zh / en UI |

## Architecture

```
Browser ──► Cloudflare Worker (Hono) ──► Microsoft Graph API
                 │   ├─ /            admin console (bulk operations)
                 │   ├─ /workbench.html  three-column mail workbench
                 │   ├─ /s/<token>   login-free share page (code receiving)
                 │   └─ /api/*       accounts · emails · share · users · external
                 ├─ D1 (binding DB)  accounts, users, groups, tags, settings
                 └─ Cron             token rotation + Telegram mail push
```

- **One codebase, three deployables.** The same Hono app ships as a Worker with static assets, as a single self-contained `worker.js` (frontend inlined), and as a Pages package (`functions/` wrappers reuse the app).
- **Schema bootstrap.** Tables are created idempotently on first request, so fresh deployments need no manual migration step. Numbered migrations in `migrations/` remain available for Wrangler-based installs.
- **Data compatibility.** The account schema follows the established `accounts` table layout; an existing compatible D1 database can be bound directly and its accounts carry over.

## Deploy

GitHub Actions builds both distributables automatically on every push to `main`; every `v*` tag publishes them on the [Releases page](https://github.com/clouddrive-code/outlook-mail-hub/releases):

- `outlook-mail-hub-worker.js` — single-file Worker (full version, cron included)
- `outlook-mail-hub-pages.zip` — Pages Direct Upload package
- `*.sha256` — checksums (`sha256sum -c <file>.sha256`)

| Method | Effort | Cron rotation | GitHub binding |
|---|---|---|---|
| 1. One-click Deploy to Cloudflare | Lowest | ✅ | Yes (auto-created repo) |
| 2. Single-file Worker (paste) | Low | ✅ | No |
| 3. Pages ZIP upload | Low | ❌ (Pages has no cron) | No |
| 4. Wrangler from source | Developer | ✅ | Optional |

### 1. One click (GitHub → Cloudflare)

Click **Deploy to Cloudflare** at the top. It provisions a D1 database (binding `DB`) from `wrangler.jsonc` and prompts for secrets (see `.dev.vars.example`): set `COOKIE_SECRET` (required, long random string) and `ADMIN_PASSWORD`. Tables are created automatically on first request; cron triggers come from `wrangler.jsonc`.

### 2. Single-file Worker (paste deploy, no GitHub binding)

Download `outlook-mail-hub-worker.js` from [Releases](https://github.com/clouddrive-code/outlook-mail-hub/releases) — or build it yourself: `npm install && npm run build:single` → `dist/worker.js` (frontend inlined, ~406 KiB). Then in the Cloudflare dashboard:

1. Workers & Pages → Create → Worker, name it (e.g. `outlook-mail-hub`), deploy the placeholder, then **Edit code**, replace everything with the file's contents, and deploy.
2. Settings → Bindings: create / bind a D1 database with binding name **`DB`**.
3. Settings → Variables and Secrets: add secrets **`ADMIN_PASSWORD`** and **`COOKIE_SECRET`** (long random string), then redeploy.
4. Settings → Triggers: add cron triggers **`0,30 * * * *`** and **`15 * * * *`** for token rotation / mail push.

No GitHub connection needed; tables auto-create on first request. To upgrade later, download the newer `outlook-mail-hub-worker.js` and paste it over the old code — bindings, secrets, and crons stay in place.

### 3. Cloudflare Pages (upload ZIP)

Download `outlook-mail-hub-pages.zip` from [Releases](https://github.com/clouddrive-code/outlook-mail-hub/releases) — or build it: `npm run build:pages-zip`. Then:

1. Workers & Pages → Create → Pages → **Upload assets** (Direct Upload), name the project, upload the ZIP, deploy.
2. Project Settings → Bindings: bind a D1 database as **`DB`** (create one under Storage & Databases → D1 first if needed).
3. Settings → Variables and Secrets: set **`ADMIN_PASSWORD`** and **`COOKIE_SECRET`**, then redeploy so the bindings take effect.

Tables auto-create on first request. To upgrade, upload the newer ZIP as a new deployment.

> ⚠️ **Pages has no Cron Triggers**: automatic token rotation and Telegram push do **not** run on Pages. Everything else — accounts, mail, share links, multi-user — works. Choose a Worker deployment if you need rotation.

### 4. Wrangler (from source)

```bash
npm install
npx wrangler d1 create outlook-mail-hub-db   # put the id into wrangler.jsonc
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put COOKIE_SECRET
npm run deploy                              # migrations + deploy
```

## Configuration

| Name | Type | Required | Description |
|---|---|---|---|
| `DB` | D1 binding | ✅ | Database for accounts, users, groups, tags, settings |
| `ASSETS` | Static assets binding | Worker + assets only | Serves `public/`; not needed for single-file / Pages builds |
| `ADMIN_PASSWORD` | Secret | Recommended | Legacy single-admin login password. Leave unset to run multi-user only (first registered user becomes admin) |
| `COOKIE_SECRET` | Secret | ✅ | Signs session cookies and captchas; use a long random string |
| `ALLOW_REGISTER` | Variable | — | `"true"` opens self-registration; default `"false"` when `ADMIN_PASSWORD` is set |
| `GPTMAIL_API_KEY` | Secret | — | Enables the temp-email feature |

Cron triggers (Worker only):

| Schedule | Job |
|---|---|
| `0,30 * * * *` | Token rotation batch — 30-minute batches during the first full pass, then automatic slowdown to roughly one refresh per account per half month |
| `15 * * * *` | Telegram new-mail push |

### Multi-user notes

- With `ALLOW_REGISTER=false`, admins create users via `POST /api/users`. With no `ADMIN_PASSWORD`, registration is open and the **first registered user becomes admin**.
- Login: leave the username empty for legacy admin password login; fill username + captcha for multi-user login.
- Plain users only see mailboxes they own; legacy accounts with `owner_id = NULL` belong to the admin. Settings and user management are admin-only. Groups / tags / temp-emails are shared across users.

## API overview

Two API surfaces are available; see [docs/API.md](./docs/API.md) for the external one.

- **Console API** (`/api/*`, session cookie): accounts CRUD + batch operations, mail folders / search / detail, share-link management, groups & tags, settings, users, rotation stats.
- **External API** (`GET /api/external/emails`, API key): fetch a mailbox's recent mail from scripts — header `X-API-Key` or `?key=`; parameters `email`, `folder`, `top`, `keyword`, `includeBody`. Generate the key under Settings → External API.
- **Share page** (`/s/<token>`, no login): latest verification code plus recent mail for one mailbox.

## Security notes

- **Use a strong admin password**: this app can read all mailbox mail and export credentials (email / password / refresh_token). A leaked admin password means every mailbox leaks; don't reuse passwords.
- **Never share export files or share links publicly**: exports contain plaintext passwords and tokens; share links are login-free code readers — send only to people you trust, regenerate / disable immediately if leaked.
- **Token rotation**: each refresh rotates the refresh_token and supersedes the old one (already-issued access tokens live at most ~1 hour). If an account suddenly turns abnormal, its token may have been used elsewhere — change the password and re-authorize.
- **Rate risk**: don't refresh / test too frequently; bursts can trigger Microsoft throttling or account security checks. The default cadence (30-minute batches for the first pass, then ~6-hour batches, about one refresh per account per half month) balances safety and free-tier limits.
- **Database & secrets**: D1 stores account passwords and tokens. Protect your Cloudflare account (enable 2FA); never commit wrangler configs with real database IDs, secrets, or database exports to a public repo.
- **Only manage your own accounts**: don't use this tool to read other people's mail; bulk-imported accounts must come from a lawful source.

## FAQ

**Which deployment should I choose?**
Worker (one-click or single-file) if you want automatic token rotation; Pages ZIP if you only need to read mail and hand out share links.

**Do I need to run migrations?**
No. Tables are created automatically on first request in every deployment form. Migrations in `migrations/` are there for Wrangler-managed installs.

**Why do some accounts fail to read mail?**
Accounts authorized only for `Mail.Read` are handled by scope fallback. Accounts with expired grants or no Graph mail permission (e.g. IMAP-only authorization) show as abnormal with the reason — they need individual re-authorization granting `Mail.Read` / `Mail.ReadWrite`.

**Can I reuse an existing database?**
Yes — bind the existing compatible D1 database as `DB` and the accounts carry over. The optional `users` table and nullable `accounts.owner_id` column are added without touching existing rows.

**How do upgrades work?**
Single-file Worker: paste the new file over the old code. Pages: upload the new ZIP. One-click / Wrangler: pull and redeploy. Bindings and secrets are unaffected in all cases.

## Development

```bash
npm install
npm test              # vitest (58 tests)
npm run build         # tsc --noEmit
npm run build:single  # dist/worker.js
npm run build:pages-zip
npm run dev           # wrangler dev
```

## Contact & sponsorship

- Developer contact: alexkunde2001@outlook.com
- ETH / Polygon: `0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD`
- BTC: `bc1qhn4m5674pkrapty3m9euycf63vvrc25828wdk0`
- SOL: `37zrfoYkB6RLjmKHdvgHhZmRQs62NCiTq6gnHdPhCGy6`
- TRON: `TUgimJHWz7bpVF9J8wha7n6QtQD3TsioY1`

## Acknowledgements & Differences

This project is a derivative work based on [roseforyou/cf-outlook-email](https://github.com/roseforyou/cf-outlook-email) (GPL-3.0), itself based on [xiaozhi349/outlookEmail](https://github.com/xiaozhi349/outlookEmail), with ideas also taken from cf_outlook. Thanks to the original authors, and to Cloudflare, Hono, and Microsoft Graph. In compliance with GPL-3.0, this project is open-sourced under the same license with full source.

| Area | roseforyou/cf-outlook-email | Outlook Mail Hub |
|---|---|---|
| UI | Glassmorphism themes | Black-and-white minimal + three-column workbench |
| Users | Single admin | Multi-user with owner scoping + captcha |
| Code extraction | Manual reading | Verification-code radar incl. grouped codes |
| Deployment | Wrangler + manual migrations | Single-file Worker, Pages ZIP, one-click, auto Release builds |
| Import | Basic bulk import | Chunked retry, update-existing token refresh |
| Security | Password login | Login rate-limit, security headers, audit log, health check |
| Bulk ops | Import/export/delete | + Batch test with failure classification, share links |

## Community

[LINUX DO](https://linux.do)

## License

[GPL-3.0-or-later](./LICENSE). Derivative works must also be open-sourced under GPL-3.0 with full source.

<!-- deploy trigger 2026-12-26 -->

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=clouddrive-code/outlook-mail-hub&type=Date)](https://star-history.com/#clouddrive-code/outlook-mail-hub&Date)
