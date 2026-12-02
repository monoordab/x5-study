# X5 Study

An installable study planner (PWA) for a daily routine of languages, backend programming, Quran and reading — with accounts and sync across devices.

**Live:** https://x5-study.x5-study-pwa.workers.dev

## Stack

| Part | Tech |
|---|---|
| App | HTML/CSS/vanilla JS, installable PWA (manifest + service worker), works offline |
| API | Cloudflare Workers (TypeScript) |
| Database | Cloudflare D1 (SQLite) |
| Auth | Email + password, PBKDF2-SHA256 hashing, HttpOnly session cookies, sign-in throttling |

## Roles and permissions

See [docs/permissions.md](docs/permissions.md). Every rule is enforced by the server and covered by
`scripts/test_permissions.mjs` (run it against `npx wrangler dev`).

## Layout

```
app/x5-study.html     the app page (also published as a claude.ai artifact)
public/               what gets served: built index.html, sync.js, sw.js, manifest, icons
src/worker.ts         the API (/api/*): accounts, sessions, progress, owner tools
src/groups.ts         groups, invites, members, roles — can() is the permission table
public/groups.js      the "DBN" (groups) screen
public/board.js       ranking, group goal and cheers inside a group
public/khatma.js      shared khatma inside a group
migrations/           D1 schema
scripts/build.py      builds public/index.html from app/x5-study.html
scripts/make_icons.py draws the icons
```

## API

| Method | Path | Body | Does |
|---|---|---|---|
| POST | /api/signup | {email, password} | create account + sign in |
| POST | /api/login | {email, password} | sign in |
| POST | /api/logout | | sign out this device |
| GET | /api/me | | current user's email |
| POST | /api/password | {current, next} | change password, sign out other devices |
| GET | /api/progress | | saved progress |
| PUT | /api/progress | {data, base, force?} | save; 409 with the newer copy if it changed elsewhere |

## How sync works

The app keeps its whole state in `localStorage` and works without internet or an account.
`public/sync.js` watches each save; when signed in it uploads after 2 seconds, and on start, on focus
and when back online it downloads a newer copy from the server. If both sides changed, it asks which to keep.

## Develop

```
python scripts/build.py                               # after editing app/x5-study.html
npx wrangler d1 migrations apply x5-study --local     # once
npx wrangler dev                                      # http://localhost:8787
```

## Deploy

```
python scripts/build.py
npx wrangler d1 migrations apply x5-study --remote    # only when migrations/ changed
npx wrangler deploy
```

After changing `public/sw.js`, bump `VERSION` so installed copies refresh.
