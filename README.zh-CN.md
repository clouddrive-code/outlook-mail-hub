<div align="center">

# Outlook Mail Hub

![Outlook Mail Hub](docs/social-preview.png)

**基于 Cloudflare 的 Outlook 批量邮箱管理 — GitHub 一键部署、Worker 单文件、Pages 上传，三种方式任选。**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/clouddrive-code/outlook-mail-hub)

[![CI](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/ci.yml/badge.svg)](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/ci.yml)
[![Release builds](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/release.yml/badge.svg)](https://github.com/clouddrive-code/outlook-mail-hub/actions/workflows/release.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](./LICENSE)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20%7C%20Pages%20%7C%20D1-F38020?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Hono](https://img.shields.io/badge/Hono-4-E36002?logo=hono&logoColor=white)](https://hono.dev/)

[English](./README.md) · [对外 API 文档](./docs/API.md) · [Releases 下载](https://github.com/clouddrive-code/outlook-mail-hub/releases)

</div>

Outlook Mail Hub 是一个自托管的 Outlook / 微软邮箱批量管理控制台，运行在 Cloudflare 上：批量导入账号、通过 Microsoft Graph 读取邮件、发放免登录收码链接、自动轮换刷新 refresh_token，还可以按多用户隔离邮箱。界面为黑白简约风格，在 Cloudflare 免费层额度内即可流畅运行。

## 效果截图

| 仪表盘 | 三栏工作台与验证码雷达 |
|---|---|
| ![Dashboard](docs/dashboard-real.png) | ![Accounts](docs/accounts.png) |
| ![Workbench](docs/workbench-real.png) | ![Settings](docs/settings.png) |

## 功能一览

> 最新版本：**v1.2.0** — 专业简约 UI + 状态色、邮件工作台合并、性能优化（体积 -25%）、真实截图。

| 模块 | 说明 |
|---|---|
| **账号管理** | 批量导入（`邮箱----密码----client_id----refresh_token`）、导出、分组、标签、批量启用 / 停用 / 移组 / 删除、删除全部异常、健康状态（失败原因、最近同步） |
| **邮件工作台** | 三栏布局（账号 \| 邮件列表 \| 阅读区，`/workbench.html`），收件箱 / 垃圾箱 / 已删除 / 聚合视图、搜索、分页、沙箱 HTML 阅读、附件、批量删除 |
| **验证码雷达** | 自动从主题与正文提取验证码，在列表、阅读区、收码页以一键复制的标签呈现 |
| **收码链接** | 单邮箱免登录链接查看最新验证码与最近邮件；可批量生成 / 复制；数据库仅存令牌哈希 |
| **Token 轮换** | Cron 定时刷新并回写轮换后的 refresh_token（CAS 防并发覆盖），按免费层子请求额度分批，带轮换进度统计，首轮刷完自动降频（仅 Worker） |
| **Graph 容错** | 权限回退 `Mail.ReadWrite → Mail.Read`，限流 / 临时错误自动重试，永久与临时失败分类并显示原因 |
| **多用户** | 可选的验证码注册 / 登录，`admin` / `user` 角色，邮箱按用户隔离；原单管理员密码登录继续可用 |
| **其他** | 临时邮箱（GPTMail）、Telegram 新邮件推送、对外 API Key、中英双语界面 |

## 架构

```
浏览器 ──► Cloudflare Worker (Hono) ──► Microsoft Graph API
             │   ├─ /                管理控制台（批量操作）
             │   ├─ /workbench.html  三栏邮件工作台
             │   ├─ /s/<token>       免登录收码页
             │   └─ /api/*           账号 · 邮件 · 收码 · 用户 · 对外 API
             ├─ D1（绑定名 DB）       账号、用户、分组、标签、设置
             └─ Cron                 token 轮换 + Telegram 邮件推送
```

- **一套代码，三种部署形态**：同一个 Hono 应用可作为 Worker + 静态资源部署，也可打包为单个自包含的 `worker.js`（前端已内联），或打包为 Pages 上传包（`functions/` 包装复用同一应用）。
- **自动建表**：首次访问时幂等创建所需表结构，全新部署无需手动迁移；`migrations/` 中的编号迁移供 Wrangler 部署使用。
- **数据兼容**：账号表结构沿用通用的 `accounts` 表布局，已有兼容的 D1 数据库可直接绑定，账号数据完整保留。

## 部署

GitHub Actions 在每次推送 `main` 时自动构建两个版本，每个 `v*` 标签还会发布到 [Releases 页面](https://github.com/clouddrive-code/outlook-mail-hub/releases)：

- `outlook-mail-hub-worker.js` — Worker 单文件（完整版，含定时任务）
- `outlook-mail-hub-pages.zip` — Pages 直接上传包
- `*.sha256` — 校验文件（`sha256sum -c <文件>.sha256`）

| 方式 | 难度 | 定时轮换 | 绑定 GitHub |
|---|---|---|---|
| 1. 一键部署到 Cloudflare | 最低 | ✅ | 是（自动建仓库） |
| 2. Worker 单文件粘贴 | 低 | ✅ | 否 |
| 3. Pages 上传 ZIP | 低 | ❌（Pages 无 Cron） | 否 |
| 4. Wrangler 源码部署 | 开发者 | ✅ | 可选 |

### 1. GitHub 一键部署到 Cloudflare

点击上方 **Deploy to Cloudflare** 按钮：按 `wrangler.jsonc` 自动创建 D1 数据库（绑定名 `DB`）并提示填写密钥（见 `.dev.vars.example`）：`COOKIE_SECRET`（必填，长随机字符串）和 `ADMIN_PASSWORD`。首次访问自动建表，Cron 触发器随配置生效。

### 2. Worker 单文件部署（粘贴部署，不绑 GitHub）

从 [Releases](https://github.com/clouddrive-code/outlook-mail-hub/releases) 下载 `outlook-mail-hub-worker.js`，或本地构建：`npm install && npm run build:single` 生成 `dist/worker.js`（前端已内联，约 406 KiB）。然后在 Cloudflare 控制台：

1. Workers & Pages → Create → Worker，起个名字（如 `outlook-mail-hub`）先部署占位代码，再点 **Edit code**，把文件内容全部粘贴覆盖后部署；
2. Settings → Bindings：创建 / 绑定 D1 数据库，绑定名 **`DB`**；
3. Settings → Variables and Secrets：添加密钥 **`ADMIN_PASSWORD`** 与 **`COOKIE_SECRET`**（长随机字符串），重新部署；
4. Settings → Triggers：添加 Cron 触发器 **`0,30 * * * *`** 与 **`15 * * * *`**（token 轮换 / 邮件推送）。

首次访问自动建表。以后升级：下载新版 `outlook-mail-hub-worker.js` 粘贴覆盖即可，绑定 / 密钥 / Cron 不受影响。

### 3. Cloudflare Pages（上传 ZIP）

从 [Releases](https://github.com/clouddrive-code/outlook-mail-hub/releases) 下载 `outlook-mail-hub-pages.zip`，或本地构建：`npm run build:pages-zip`。然后：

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

## 配置

| 名称 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `DB` | D1 绑定 | ✅ | 存储账号、用户、分组、标签、设置 |
| `ASSETS` | 静态资源绑定 | 仅 Worker + 资源形态 | 托管 `public/`；单文件 / Pages 形态不需要 |
| `ADMIN_PASSWORD` | Secret | 建议 | 单管理员登录密码；不设置则纯多用户模式（首个注册用户成为管理员） |
| `COOKIE_SECRET` | Secret | ✅ | 签名会话 Cookie 与验证码，请用长随机字符串 |
| `ALLOW_REGISTER` | 变量 | — | `"true"` 开放自助注册；设置了 `ADMIN_PASSWORD` 时默认 `"false"` |
| `GPTMAIL_API_KEY` | Secret | — | 启用临时邮箱功能 |

Cron 触发器（仅 Worker）：

| 表达式 | 任务 |
|---|---|
| `0,30 * * * *` | Token 轮换批次 — 首轮每 30 分钟一批，全部刷完后自动降频为单号约半个月一次 |
| `15 * * * *` | Telegram 新邮件推送 |

### 多用户说明

- `ALLOW_REGISTER=false` 时，管理员通过 `POST /api/users` 创建用户；未设置 `ADMIN_PASSWORD` 时开放注册，**首个注册用户自动成为管理员**。
- 登录：用户名留空 = 管理员密码登录；填写用户名 + 验证码 = 多用户登录。
- 普通用户只看自己名下的邮箱；`owner_id` 为空的旧账号归管理员。系统设置与用户管理仅管理员可用；分组 / 标签 / 临时邮箱为全体用户共享。

## API 概览

提供两套 API，对外 API 详见 [docs/API.md](./docs/API.md)。

- **控制台 API**（`/api/*`，会话 Cookie）：账号增删改查与批量操作、邮件文件夹 / 搜索 / 详情、收码链接管理、分组与标签、系统设置、用户管理、轮换进度。
- **对外 API**（`GET /api/external/emails`，API Key）：供脚本拉取指定邮箱的最近邮件；请求头 `X-API-Key` 或查询参数 `?key=`，参数 `email`、`folder`、`top`、`keyword`、`includeBody`。在「系统设置 → 对外 API」生成 Key。
- **收码页**（`/s/<token>`，免登录）：单个邮箱的最新验证码与最近邮件。

## 安全提醒

- **管理密码务必设强密码**：本站可查看全部邮箱邮件并导出账号凭证（邮箱 / 密码 / refresh_token），管理密码泄露等于全部邮箱泄露，不要与其它网站共用密码。
- **不要公开分享导出文件与收码链接**：导出文件含明文密码与令牌；收码链接免登录可看验证码，只发给可信的人，泄露后立即重新生成或禁用。
- **令牌轮换**：开启定时刷新后，微软每次刷新都会轮换 refresh_token，旧令牌被取代失效（已签发的访问令牌最多再有效约 1 小时）；若某账号突然刷新失败变异常，可能令牌已被他人抢先使用，请尽快改密并重新授权。
- **频率风险**：刷新 / 测试不要设得太频繁，短时间大量请求可能触发微软限流或账号安全验证；首轮每 30 分钟一批、刷完后自动降频为每 6 小时一批（单号约半个月一次），是兼顾安全与免费额度的节奏。
- **数据库与密钥**：D1 中存有账号密码与令牌，请保护好 Cloudflare 账号（开启 2FA），不要把含真实数据库 ID 的 wrangler 配置、Secret 或数据库导出提交到公开仓库。
- **仅管理自己的账号**：请勿用本工具读取他人邮箱；批量导入的账号请确保来源合法。

## 常见问题

**该选哪种部署方式？**
需要自动刷新 token 就选 Worker（一键或单文件）；只看邮件、发收码链接，Pages 上传 ZIP 即可。

**需要手动执行数据库迁移吗？**
不需要。三种部署形态都在首次访问时自动建表；`migrations/` 供 Wrangler 部署使用。

**为什么有些账号读不到邮件？**
只授权了 `Mail.Read` 的账号会通过权限回退正常读取；授权已过期或没有 Graph 邮件权限（如仅 IMAP 授权）的账号会标记为异常并显示原因，需要逐个重新授权并授予 `Mail.Read` / `Mail.ReadWrite`。

**能沿用已有数据库吗？**
可以。把已有的兼容 D1 数据库绑定为 `DB` 即可，账号全部保留；可选的 `users` 表与可空的 `accounts.owner_id` 列会自动补齐，不影响现有数据。

**如何升级？**
单文件 Worker 粘贴新版覆盖；Pages 上传新版 ZIP；一键 / Wrangler 拉取后重新部署。绑定与密钥在所有方式下都不受影响。

## 开发

```bash
npm install
npm test              # vitest（58 个测试）
npm run build         # tsc --noEmit
npm run build:single  # dist/worker.js
npm run build:pages-zip
npm run dev           # wrangler dev
```

## 联系与赞助

- 开发者联系：alexkunde2001@outlook.com
- ETH / Polygon：`0xab6a74B217D0F1A35c46dcfa5298cE0edB8676dD`
- BTC：`bc1qhn4m5674pkrapty3m9euycf63vvrc25828wdk0`
- SOL：`37zrfoYkB6RLjmKHdvgHhZmRQs62NCiTq6gnHdPhCGy6`
- TRON：`TUgimJHWz7bpVF9J8wha7n6QtQD3TsioY1`

## 致谢与差异

本项目是基于 [roseforyou/cf-outlook-email](https://github.com/roseforyou/cf-outlook-email)（GPL-3.0）的二次开发，该项目源自 [xiaozhi349/outlookEmail](https://github.com/xiaozhi349/outlookEmail)，并吸收了 cf_outlook 的部分思路。感谢原作者们，以及 Cloudflare、Hono 与 Microsoft Graph。遵循 GPL-3.0，本项目以相同协议开源并提供完整源代码。

| 方面 | roseforyou/cf-outlook-email | Outlook Mail Hub |
|---|---|---|
| 界面 | 毛玻璃主题 | 黑白简约 + 三栏工作台 |
| 用户 | 单管理员 | 多用户隔离 + 图形验证码 |
| 取码 | 手动看邮件 | 验证码雷达（含分组码） |
| 部署 | Wrangler + 手动迁移 | 单文件 Worker、Pages ZIP、一键部署、自动 Release |
| 导入 | 基础批量导入 | 分批重试、更新已存在账号令牌 |
| 安全 | 密码登录 | 登录限流、安全头、审计日志、健康检查 |
| 批量 | 导入/导出/删除 | + 批量测试分类、分享收码链接 |

## 社区

[LINUX DO](https://linux.do)

## 许可证

[GPL-3.0-or-later](./LICENSE)。衍生作品也必须以 GPL-3.0 开源并提供完整源代码。

## Star 历史

[![Star History Chart](https://api.star-history.com/svg?repos=clouddrive-code/outlook-mail-hub&type=Date)](https://star-history.com/#clouddrive-code/outlook-mail-hub&Date)
