# X5 Plan — START HERE

Read this whole file before touching anything. It is the project's memory between chats.
Last updated: 2026-12-01.

## The owner and how to work with him

- He writes Levantine (Syrian) Arabic. Answer in the same dialect, always addressing him in the **masculine**.
- He is learning backend development (Node.js, TypeScript, PostgreSQL, NestJS) — this repo is also his portfolio
  project, so keep the code readable and explain backend choices briefly when they matter.
- He wants the work done, not a list of options: decide, build, check, then report in short plain Arabic.
- Check the layout yourself (phone 390 px and desktop, dark and light) before saying something is done.
- Never commit secrets or his personal data: **this repo is public**.

## What X5 Plan is

An installable study planner (PWA) that grew into a small app for his family/cousins:

1. **His personal study program** — Today checklist, languages (German/English courses from `D:\Courses`), backend
   roadmap, Quran wird + hifz (memorisation) + full adhkar texts, Zad (Islamic studies) review, reading, to-dos,
   focus timer, flashcards, badges.
2. **Accounts + sync** across devices.
3. **Groups ("جماعتي")** with roles, single-use invite links, and **"لمّات"** (group plans: vote on place/time,
   RSVP, who brings what, cost split, chat).

Everyone else who signs up gets an **empty personal plan** (`plan = 'basic'`); only his account has
`plan = 'x5'` (his own courses, roadmap, Zad, memorised juz 28–30).

## Where things live

| What | Where |
|---|---|
| Live app | https://x5-study.x5-study-pwa.workers.dev (Cloudflare Worker `x5-study`) |
| Code (public) | https://github.com/monoordab/x5-study — push as **monoordab** (repo config already sets it) |
| Database | Cloudflare D1 `x5-study` (id in `wrangler.jsonc`) |
| claude.ai copy of the page | artifact `https://claude.ai/artifact/AYxx7KbWm6dhdMKb4VXTUV` (pinned in his sidebar; uses the artifact `db`, not this API) |
| Offline copy | `C:\Users\user\Desktop\X5 Plan (offline).html` (the page wrapped with a head; localStorage only) |
| Identity/colour canvas | artifact `https://claude.ai/artifact/8ZdLJGguZoAbKzx1xy5PcD` |
| Old pre-redesign page | `C:\Users\user\Projects\x5-study\` (backup only, not used) |

## Repo layout

```
app/x5-study.html      THE app page (personal planner). Also published to the claude.ai artifact as-is.
public/                served files: index.html (BUILT — don't edit), sync.js, groups.js, outings.js,
                       admin.js, sw.js, manifest.webmanifest, icons/
src/worker.ts          API entry: accounts, sessions, progress sync, owner tools, router
src/http.ts            shared helpers + User type + colour list
src/groups.ts          groups, invites, members, roles — can() is the permission table
src/outings.ts         لمّات — canManage() decides organiser powers
migrations/0001..0004  D1 schema (apply in order)
docs/permissions.md    every rule, for people; keep in sync with the code
scripts/build.py       app/x5-study.html → public/index.html (+ PWA head, X5_DEFAULT_PLAN='basic', script tags)
scripts/make_icons.py  draws the PNG icons
scripts/test_permissions.mjs  72 checks: accounts, approval, groups, invites (LOCAL dev server only)
scripts/test_outings.mjs      38 checks for لمّات (LOCAL dev server only)
```

## How to change, test, ship

```bash
python scripts/build.py                                   # after editing app/x5-study.html
npx wrangler d1 migrations apply x5-study --local          # after adding a migration
npx wrangler dev --port 8787                               # http://127.0.0.1:8787
node scripts/test_permissions.mjs && node scripts/test_outings.mjs
npx wrangler d1 migrations apply x5-study --remote         # only when migrations/ changed
npx wrangler deploy
git add -A && git commit && git push
```

Then also, when the page changed:
- republish the claude.ai artifact from `app/x5-study.html` with its `url` (above);
- rebuild the offline copy: the page wrapped in `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" ...></head><body>` … `</body></html>`, saved to the Desktop path above.

Rules that bite:
- **Bump `VERSION` in `public/sw.js`** whenever any public file changes, or installed apps keep the old copy.
- In the Claude desktop preview, `.claude/launch.json` in the user's home has `x5-pwa` (static, port 8765) and
  `x5-dev` (wrangler dev, port 8787, runs from this folder via `cmd /c cd /d ...`).
- If `wrangler` suddenly says "not authenticated", a stray `C:\Users\user\.wrangler` folder appeared (wrangler run
  from the home dir). Rename it away; the real login lives under `%APPDATA%\xdg.config\.wrangler`.
- The test scripts make throw-away `@example.test` accounts and promote one to superadmin through the **local**
  DB; never point them at production. Clean prod test rows with
  `DELETE FROM users WHERE email LIKE '%@example.test'`.
- The page (`app/x5-study.html`) is shared by three hosts: the PWA (signed-in, `basic` by default), the claude.ai
  artifact and the offline file (both default to his `x5` plan). Code that only makes sense in the PWA goes in
  `public/*.js`, not in the page.
- `window.claude` exists only inside claude.ai; the page falls back to localStorage elsewhere.

## Security model (summary — details in docs/permissions.md)

- Passwords: PBKDF2-SHA256 (100k), per-user salt. Sessions: random token in an HttpOnly Secure SameSite=Lax cookie,
  only its SHA-256 stored. Sign-in throttled per IP and per email. Writes must come from the site's own origin.
- Account roles: `superadmin` (only his account; set by SQL, no API grants it) and `user`.
- **New accounts wait for approval** (`approved = 0`): they can only see/edit their own profile until he approves
  them in the "الإدارة" tab. Reject deletes a waiting account; approved accounts can only be switched off.
- Group roles owner/admin/member; invite links are unique and **single-use** (use claimed atomically).
- Members never see each other's emails or personal progress.
- On a shared device, local progress from a different account is cleared before syncing (`meta.owner` in sync.js).

## Design

- Identity "Night · Ink": near-black ground `#010309`, surfaces in even steps
  (`#091018` card → `#171D26` raised → `#272E38` sunk → `#464E58` line), coral `#FF6542` for actions,
  mint `#3EE0A6` for anything done. Light variant follows the system setting.
- Fonts: Rubik (everything), Amiri (Quran/adhkar). Logo: coral disc with a dark "X5".
- Tokens live at the top of `app/x5-study.html`; `public/*.js` reuse them (`var(--accent)` etc.).

## Progress log

- 2026-11-11 Study plan + first claude.ai artifact (languages, backend roadmap, Zad review).
- 2026-11-24 Calm redesign: Today checklist first, sub-tabs, auto-"done".
- 2026-11-30 PWA on Cloudflare; accounts + sync (D1); GitHub repo; rebrand to X5 Plan ("Night").
- 2026-11-30 Groups with roles, invite links, per-account plans; contrast pass.
- 2026-11-30 Owner approval for new accounts; single-use invites; "الإدارة" tab.
- 2026-12-01 "Ink" palette; **لمّات** (outings) with votes, RSVP, items, costs, chat.

## Open / next

- Home: a small "your next لمّة" card under Today (needs an endpoint listing upcoming plans across groups).
- Forgot-password: needs email sending (custom domain + Cloudflare Email, or Resend). Until then he can
  switch accounts off/on but not reset passwords.
- Group challenges (shared khatma: split 30 juz; opt-in streak board).
- Custom domain (would also give a nicer URL than `x5-study.x5-study-pwa.workers.dev`).
- Possible later: move the page to React/TypeScript; write the API again in NestJS + PostgreSQL as his learning project.
- The Figma file "X5 Plan — Colours" in his drafts is empty and can be deleted.
