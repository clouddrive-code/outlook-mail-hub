# Outlook Mail Hub

**Bulk Outlook mailbox management on Cloudflare — Worker, Pages, or one click.**

[中文](./README.zh-CN.md) · [External API](./docs/API.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/clouddrive-code/outlook-mail-hub)

Outlook Mail Hub merges two projects into one codebase:

- **[cf-outlook-email](https://github.com/clouddrive-code/cf-outlook-email)** (the base): Hono Worker + D1, bulk account import/export, groups & tags, per-mailbox share （收码） links with batch generation, scope-fallback Graph reads (`Mail.ReadWrite → Mail.Read`), health/error reporting, bulk test & delete-abnormal, and cron token rotation that refreshes every account (30-minute batches at first, auto-slowing to roughly a half-month cycle once the first full pass completes).
- **[cf_outlook](https://github.com/clouddrive-code/cf_outlook)**: three-column mail workbench (`/workbench.html`), verification-code radar, multi-user accounts with roles, and a stateless SVG captcha for login/registration.

The UI is black & white minimal throughout. Existing cf-outlook-email databases are compatible: the schema and API are unchanged, migration `0006_users.sql` only adds an optional `users` table and a nullable `accounts.owner_id`.

## Features

- **Accounts**: bulk import (`email----password----client_id----refresh_token`), export, groups, tags, batch enable/disable/move/delete, delete-all-abnormal, per-account health (`last_error`, last sync).
- **Mail**: inbox/junk/deleted/aggregate folders, search, pagination, HTML reading in a sandboxed frame, attachments, batch delete — plus a **code radar** that extracts verification codes into one-click-copy chips.
- **Share links**: per-mailbox login-free links showing the latest code + recent mail; batch generate/copy; only token hashes are stored.
- **Token rotation (Worker only)**: cron refresh with rotated refresh-token write-back (compare-and-swap), subrequest budgeting for the free plan, rotation-progress stats, automatic slowdown after the first full cycle.
- **Multi-user (optional)**: register/login with captcha, `admin`/`user` roles, per-user mailbox ownership (plain users see only their own accounts; legacy accounts with `owner_id = NULL` belong to the admin). Legacy single-admin password login keeps working whether or not any users exist.
- **Extras**: temp-email integration (GPTMail), Telegram new-mail push, external API key endpoints, zh/en UI.

## Deploy

### 1. One click (GitHub → Cloudflare)

Click **Deploy to Cloudflare** above. It provisions a D1 database (binding `DB`) from `wrangler.jsonc` and prompts for secrets (see `.dev.vars.example`): set `COOKIE_SECRET` (required, long random string) and `ADMIN_PASSWORD`. Tables are created automatically on first request; cron triggers come from `wrangler.jsonc`.

### 2. Single-file Worker (paste deploy)

```bash
npm install
npm run build:single   # -> dist/worker.js (frontend inlined, ~406 KiB)
```

Create a Worker in the Cloudflare dashboard, paste `dist/worker.js`, then:

1. Bind a D1 database as **`DB`** (Settings → Bindings).
2. Set secrets **`ADMIN_PASSWORD`** and **`COOKIE_SECRET`**.
3. Add cron triggers **`0,30 * * * *`** and **`15 * * * *`** for token rotation / mail push.

No GitHub connection needed; tables auto-create on first request. To reuse an existing cf-outlook-email database, bind that same D1 database — your accounts carry over.

### 3. Cloudflare Pages (upload ZIP)

```bash
npm run build:pages-zip   # -> dist/outlook-mail-hub-pages.zip
```

Upload the ZIP via Pages → Create → Direct Upload, then bind D1 as **`DB`** and set `ADMIN_PASSWORD` / `COOKIE_SECRET` in project settings.

> ⚠️ **Pages has no Cron Triggers**: automatic token rotation and Telegram push do **not** run on Pages. Everything else (accounts, mail, share links, multi-user) works. Use the Worker deployment if you need rotation.

### 4. Wrangler (from source)

```bash
npm install
npx wrangler d1 create outlook-mail-hub-db   # put the id into wrangler.jsonc
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put COOKIE_SECRET
npm run deploy                              # migrations + deploy
```

## Multi-user notes

- `ALLOW_REGISTER` var: `"false"` (default in `wrangler.jsonc`) disables self-registration when `ADMIN_PASSWORD` is set; admins can still create users via `POST /api/users`. Set it to `"true"` to open registration. With no `ADMIN_PASSWORD`, registration is open and the **first registered user becomes admin**.
- Login: leave the username empty for legacy admin password login; fill username + captcha for multi-user login.
- Settings and user management are admin-only. Groups/tags/temp-emails are shared across users.

## Security notes

- **Use a strong admin password**: this app can read all mailbox mail and export credentials (email/password/refresh_token). A leaked admin password means every mailbox leaks; don't reuse passwords.
- **Never share export files or share links publicly**: exports contain plaintext passwords and tokens; share links are login-free code readers — send only to people you trust, regenerate/disable immediately if leaked.
- **Token rotation**: each refresh rotates the refresh_token and supersedes the old one (already-issued access tokens live at most ~1 hour). If an account suddenly turns abnormal, its token may have been used elsewhere — change the password and re-authorize.
- **Rate risk**: don't refresh/test too frequently; bursts can trigger Microsoft throttling or account security checks. The default cadence (30-minute batches for the first pass, then ~6-hour batches, about one refresh per account per half month) balances safety and free-tier limits.
- **Database & secrets**: D1 stores account passwords and tokens. Protect your Cloudflare account (enable 2FA); never commit wrangler configs with real database IDs, secrets, or database exports to a public repo.
- **Only manage your own accounts**: don't use this tool to read other people's mail; bulk-imported accounts must come from a lawful source.

## Development

```bash
npm test            # vitest (58 tests)
npm run build       # tsc --noEmit
npm run build:single
npm run build:pages-zip
npm run dev         # wrangler dev
```

## Contact & sponsorship

- Developer contact: alexkunde2001@outlook.com
- ETH / Polygon: `0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD`
- BTC: `bc1qhn4m5674pkrapty3m9euycf63vvrc25828wdk0`
- SOL: `37zrfoYkB6RLjmKHdvgHhZmRQs62NCiTq6gnHdPhCGy6`
- TRON: `TUgimJHWz7bpVF9J8wha7n6QtQD3TsioY1`

## Acknowledgements

Built by merging [cf-outlook-email](https://github.com/clouddrive-code/cf-outlook-email) (itself derived from [xiaozhi349/outlookEmail](https://github.com/xiaozhi349/outlookEmail)) and [cf_outlook](https://github.com/clouddrive-code/cf_outlook). Thanks to Cloudflare (Workers/Pages/D1), Hono, Microsoft Graph, and the original authors.

## License

[GPL-3.0-or-later](./LICENSE). Derivative works must also be open-sourced under GPL-3.0 with full source.
