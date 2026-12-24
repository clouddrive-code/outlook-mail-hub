# Outlook Mail Hub

**基于 Cloudflare 的 Outlook 批量邮箱管理 — Worker 单文件、Pages 上传、GitHub 一键部署。**

[English](./README.md) · [对外 API 文档](./docs/API.md)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/clouddrive-code/outlook-mail-hub)

本项目合并了两个仓库的长处：

- **[cf-outlook-email](https://github.com/clouddrive-code/cf-outlook-email)**（主干）：Hono Worker + D1，批量导入/导出、分组与标签、单邮箱收码链接（含批量生成/复制）、Graph 权限回退读取（`Mail.ReadWrite → Mail.Read`）、账号健康度/失败原因、批量测试与删除异常账号、Cron 定时刷新 token（首轮每 30 分钟一批，全部刷完后自动降频为约半个月一轮）。
- **[cf_outlook](https://github.com/clouddrive-code/cf_outlook)**：三栏邮件工作台（`/workbench.html`）、验证码雷达、多用户与角色权限、无状态 SVG 验证码登录/注册。

界面为黑白简约风格。与 cf-outlook-email 的数据库完全兼容：表结构和 API 不变，迁移 `0006_users.sql` 只新增可选的 `users` 表和可空的 `accounts.owner_id` 列，现有账号可直接迁移。

## 功能

- **账号**：批量导入（`邮箱----密码----client_id----refresh_token`）、导出、分组、标签、批量启用/停用/移组/删除、删除全部异常、健康状态（失败原因、最近同步）。
- **邮件**：收件箱/垃圾箱/已删除/聚合视图、搜索、分页、沙箱 HTML 阅读、附件、批量删除；**验证码雷达**自动提取验证码，一键复制。
- **收码链接**：单邮箱免登录链接看最新验证码与最近邮件；可批量生成/复制；数据库仅存令牌哈希。
- **Token 轮换（仅 Worker）**：Cron 强制刷新并回写轮换后的 refresh_token（CAS 防并发覆盖），按免费层子请求额度分批，带轮换进度统计，首轮刷完自动降频。
- **多用户（可选）**：验证码注册/登录，`admin`/`user` 角色，邮箱按用户隔离（普通用户只看自己的账号；`owner_id` 为空的旧账号归管理员）。无论是否启用多用户，原单管理员密码登录都可继续使用。
- **其他**：临时邮箱（GPTMail）、Telegram 新邮件推送、对外 API Key、中英双语界面。

## 部署

**两种方式都支持**：把 ZIP 上传到 Cloudflare Pages，或把单文件粘贴到 Worker。不需要自己构建：GitHub Actions 在每次推送 `main` 时自动生成两个版本，每个 `v*` 标签还会发布到 [Releases 页面](https://github.com/clouddrive-code/outlook-mail-hub/releases)：

- `outlook-mail-hub-worker.js` — Worker 单文件（完整版，定时刷新 token 可运行）
- `outlook-mail-hub-pages.zip` — Pages 直接上传包
- `*.sha256` — 校验文件（`sha256sum -c <文件>.sha256`）

从 Releases 下载稳定版，或从最新一次 **Release builds** 工作流的 artifacts 下载每次 `main` 推送的构建（保留 30 天），然后按下面第 2 或第 3 种方式部署。本地执行 `npm run build:single` / `npm run build:pages-zip` 生成的也是同样的文件。

### 1. GitHub 一键部署到 Cloudflare

点击上方 **Deploy to Cloudflare** 按钮：按 `wrangler.jsonc` 自动创建 D1 数据库（绑定名 `DB`）并提示填写密钥（见 `.dev.vars.example`）：`COOKIE_SECRET`（必填，长随机字符串）和 `ADMIN_PASSWORD`。首次访问自动建表，Cron 触发器随配置生效。

### 2. Worker 单文件部署（粘贴部署，不绑 GitHub）

从 [Releases](https://github.com/clouddrive-code/outlook-mail-hub/releases) 下载 `outlook-mail-hub-worker.js`（或本地构建：`npm install && npm run build:single` 生成 `dist/worker.js`，前端已内联，约 406 KiB）。然后在 Cloudflare 控制台：

1. Workers & Pages → Create → Worker，起个名字（如 `outlook-mail-hub`）先部署占位代码，再点 **Edit code**，把文件内容全部粘贴覆盖后部署；
2. Settings → Bindings：创建/绑定 D1 数据库，绑定名 **`DB`**；
3. Settings → Variables and Secrets：添加密钥 **`ADMIN_PASSWORD`** 与 **`COOKIE_SECRET`**（长随机字符串），重新部署；
4. Settings → Triggers：添加 Cron 触发器 **`0,30 * * * *`** 与 **`15 * * * *`**（token 轮换 / 邮件推送）。

首次访问自动建表。想沿用 cf-outlook-email 的现有数据，直接绑定原来那个 D1 数据库即可，账号全部保留。以后升级：下载新版 `outlook-mail-hub-worker.js` 粘贴覆盖即可（绑定/密钥/Cron 不受影响）。

### 3. Cloudflare Pages（上传 ZIP）

从 [Releases](https://github.com/clouddrive-code/outlook-mail-hub/releases) 下载 `outlook-mail-hub-pages.zip`（或本地构建：`npm run build:pages-zip`）。然后：

1. Workers & Pages → Create → Pages → **Upload assets**（直接上传），起项目名，上传 ZIP 并部署；
2. 项目 Settings → Bindings：绑定 D1 数据库，绑定名 **`DB`**（没有的话先在 Storage & Databases → D1 里创建一个）；
3. Settings → Variables and Secrets：设置 **`ADMIN_PASSWORD`** 与 **`COOKIE_SECRET`**，然后重新部署一次让绑定生效。

首次访问自动建表。升级时把新版 ZIP 作为新部署上传即可。

> ⚠️ **Pages 没有 Cron 定时任务**：自动刷新 token 与 Telegram 推送在 Pages 上**不会运行**，其余功能（账号、邮件、收码链接、多用户）都正常。需要自动轮换请用 Worker 部署。

### 4. Wrangler 源码部署

```bash
npm install
npx wrangler d1 create outlook-mail-hub-db   # 把输出的 id 填入 wrangler.jsonc
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put COOKIE_SECRET
npm run deploy                              # 先迁移后部署
```

## 多用户说明

- `ALLOW_REGISTER` 变量：`wrangler.jsonc` 默认 `"false"`，设置了 `ADMIN_PASSWORD` 时不开放自助注册，管理员可通过 `POST /api/users` 创建用户；改为 `"true"` 开放注册。未设置 `ADMIN_PASSWORD` 时开放注册，**首个注册用户自动成为管理员**。
- 登录：用户名留空 = 管理员密码登录；填写用户名 + 验证码 = 多用户登录。
- 系统设置与用户管理仅管理员可用；分组/标签/临时邮箱为全体用户共享。

## 安全提醒

- **管理密码务必设强密码**：本站可查看全部邮箱邮件并导出账号凭证（邮箱/密码/refresh_token），管理密码泄露等于全部邮箱泄露，不要与其它网站共用密码。
- **不要公开分享导出文件与收码链接**：导出文件含明文密码与令牌；收码链接免登录可看验证码，只发给可信的人，泄露后立即重新生成或禁用。
- **令牌轮换**：开启定时刷新后，微软每次刷新都会轮换 refresh_token，旧令牌被取代失效（已签发的访问令牌最多再有效约 1 小时）；若某账号突然刷新失败变异常，可能令牌已被他人抢先使用，请尽快改密并重新授权。
- **频率风险**：刷新/测试不要设得太频繁，短时间大量请求可能触发微软限流或账号安全验证；首轮每 30 分钟一批、刷完后自动降频为每 6 小时一批（单号约半个月一次），是兼顾安全与免费额度的节奏。
- **数据库与密钥**：D1 中存有账号密码与令牌，请保护好 Cloudflare 账号（开启 2FA），不要把含真实数据库 ID 的 wrangler 配置、Secret 或数据库导出提交到公开仓库。
- **仅管理自己的账号**：请勿用本工具读取他人邮箱；批量导入的账号请确保来源合法。

## 开发

```bash
npm test            # vitest（58 个测试）
npm run build       # tsc --noEmit
npm run build:single
npm run build:pages-zip
npm run dev         # wrangler dev
```

## 联系与赞助

- 开发者联系：alexkunde2001@outlook.com
- ETH / Polygon：`0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD`
- BTC：`bc1qhn4m5674pkrapty3m9euycf63vvrc25828wdk0`
- SOL：`37zrfoYkB6RLjmKHdvgHhZmRQs62NCiTq6gnHdPhCGy6`
- TRON：`TUgimJHWz7bpVF9J8wha7n6QtQD3TsioY1`

## 致谢

本项目合并自 [cf-outlook-email](https://github.com/clouddrive-code/cf-outlook-email)（源自 [xiaozhi349/outlookEmail](https://github.com/xiaozhi349/outlookEmail)）与 [cf_outlook](https://github.com/clouddrive-code/cf_outlook)。感谢 Cloudflare（Workers/Pages/D1）、Hono、Microsoft Graph 与原作者们。

## 许可证

[GPL-3.0-or-later](./LICENSE)。衍生作品也必须以 GPL-3.0 开源并提供完整源代码。
