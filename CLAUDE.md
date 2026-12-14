# X5 Plan — START HERE

Read this whole file before touching anything. It is the project's memory between chats.
Last updated: 2026-12-14. Program start date (default) = Friday 2026-12-04 (`defaultStart()`), sw v49.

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
public/                served files: index.html (BUILT — don't edit), sync.js, groups.js, family.js,
                       admin.js, share.js, sw.js, manifest.webmanifest, icons/
src/worker.ts          API entry: accounts, sessions, progress sync, family workspace, owner tools, router
src/http.ts            shared helpers + User type + colour list
src/groups.ts          groups, invites, members, roles — can() is the permission table
src/outings.ts         لمّات — canManage() decides organiser powers
migrations/0001..0006  D1 schema (apply in order)
docs/permissions.md    every rule, for people; keep in sync with the code
scripts/build.py       app/x5-study.html → public/index.html (+ PWA head, X5_DEFAULT_PLAN='basic', script tags)
src/board.ts           opt-in group ranking, weekly group goal, cheers; stats() computes totals from synced progress
src/shares.ts          share packs (habits/adhkar/books behind a code): create, preview, delete
src/family.ts          family profiles and daily progress with separate consent, assigned tasks, stars, shared material names
migrations/0012       daily study entries and one-time family-task star awards
migrations/0014       recurring family tasks and daily check-ins / star awards
migrations/0015       task types, progress states, steps, and reminder preferences
scripts/test_family.mjs  family consent, daily-progress visibility, task permissions, stars, materials (LOCAL only)
scripts/test_admin.mjs  admin account creation, password reset and activity metrics (LOCAL only)
public/share.js        «شارك برنامجك» card in الإعدادات + the preview/add dialog for `/?pack=CODE`
scripts/test_shares.mjs 10 checks (LOCAL dev server only)
src/khatma.ts          shared khatma (30 parts to take and finish)
public/khatma.js       the khatma block inside a group
public/board.js        the "الترتيب" block inside a group
scripts/test_board.mjs  46 checks: ranking, streak rules, group goal, cheers (LOCAL dev server only)
scripts/test_khatma.mjs 25 checks for the khatma (LOCAL dev server only)
scripts/make_icons.py  draws the PNG icons
scripts/test_permissions.mjs  72 checks: accounts, approval, groups, invites (LOCAL dev server only)
scripts/test_outings.mjs      44 checks for لمّات (LOCAL dev server only)
```

## How to change, test, ship

```bash
python scripts/build.py                                   # after editing app/x5-study.html
npx wrangler d1 migrations apply x5-study --local          # after adding a migration
npx wrangler dev --port 8787                               # http://127.0.0.1:8787
node scripts/test_permissions.mjs && node scripts/test_outings.mjs && node scripts/test_board.mjs && node scripts/test_khatma.mjs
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
- Active sessions have browser/device user-agent and last-seen timestamps (`0021_session_activity.sql`); users can view/end
  their other sessions in Account, and the app owner can view/end a user's sessions in Users. No IP addresses stored.
- Account roles: `superadmin` (only his account; set by SQL, no API grants it) and `user`.
- **New accounts wait for approval** (`approved = 0`): they can only see/edit their own profile until he approves
  them in the "مستخدمين" tab. Reject deletes a waiting account. The app owner can also delete approved accounts
  there with the action confirmation password, unless that account owns a shared family space.
- Creating a username account can attach it directly to one family space the app owner owns, as member or supervisor.
  Supervisor selection requires the action confirmation password. Global account role remains `user`.
- Group roles owner/admin/member; invite links are unique and **single-use** (use claimed atomically).
- Members never see each other's emails or private plans. Regular members share a limited family progress summary; managers can opt in or out. Education profile and detailed daily logs remain separately opt-in.
- On a shared device, local progress from a different account is cleared before syncing (`meta.owner` in sync.js).

## Navigation (page + public/*.js)

- Every screen is a `.view`; `SEC_OF` in the page maps it to a section, including owner-only `admin`. Move between screens with
  `window.X5Nav.go(name)`; listen for the `x5-view` event to render. `X5Nav.action(view, {label, run})` sets the main
  button for views the page doesn't own. The DBN tab and the account/admin tiles stay hidden without the PWA scripts.

## Design

**Button template (2026-12-03, use it for every new row/screen):**
- One main call-to-action per screen/sheet: `.btn` (accent, full width, 44-48 px). Cancel = `.golink` under it.
- Rows are `[check] [title + chips] [⋯]`. Chips are information only, never actions.
- Everything secondary lives behind the row's `⋯` (`.more`, toggles `aria-expanded`), which opens a `.rowbar` under the row
  with equal-width `.act` buttons in a fixed order: **primary/soft first (تعديل) → neutral (أجّل) → danger last (احذف, outlined,
  turns solid "متأكد؟" on the first tap)**. Inline on the row only the actions you use all the time (steppers +1/+5, «اقرأ»).
- Sizes: `.act` 40 px, `.more` 36 px, `.chk` 26 px; `.mini`/`.step` are for compact inline spots only.
- Every delete link is now the `.del` danger button (bin icon, outlined → solid when armed) and the habit «تعديل» is a soft button;
  habits/exams/books/courses/cards/dhikr list use them. Exams have «تعديل» too (`openExamSheet(id)`, `editEx`; progress `done` is kept, clamped to the new total).
- Tasks: `todoRow` (moreTd/ppOpen). Today rows: `item` in `renderToday` (moreRow). Adhkar rows have no ⋯ (never postponed).

- Identity "Night · Ink": near-black ground `#010309`, surfaces in even steps
  (`#091018` card → `#171D26` raised → `#272E38` sunk → `#464E58` line), coral `#FF6542` for actions,
  mint `#3EE0A6` for anything done. Light variant follows the system setting (its coral is darker, `#C23A1F`, for contrast).
- Fonts: Rubik (everything), Amiri (Quran/adhkar). Logo: coral disc with a dark "X5".
- Tokens live at the top of `app/x5-study.html`; `public/*.js` reuse them (`var(--accent)` etc.).

## Progress log

- 2026-11-11 Study plan + first claude.ai artifact (languages, backend roadmap, Zad review).
- 2026-11-24 Calm redesign: Today checklist first, sub-tabs, auto-"done".
- 2026-11-30 PWA on Cloudflare; accounts + sync (D1); GitHub repo; rebrand to X5 Plan ("Night").
- 2026-11-30 Groups with roles, invite links, per-account plans; contrast pass.
- 2026-11-30 Owner approval for new accounts; single-use invites; "الإدارة" tab.
- 2026-12-01 "Ink" palette; **لمّات** (outings) with votes, RSVP, items, costs, chat.
- 2026-12-01 New layout from the approved mock-up (`https://claude.ai/artifact/WqLM1FwJzUhMAdeW1QHe5C`): 5 sections
  (اليوم، دراستي، ديني، **DBN** = groups, المزيد), bottom bar / desktop side bar, Today grouped هلق/الباقي/خلص,
  "new task" bottom sheet with priority, next-لمّة card (`GET /api/outings/next`). Tests 72 + 44 pass locally.
- 2026-12-01 "ملخّصي" tab under اليوم (streaks, 7-day chart, totals vs the week before) and the opt-in ranking in
  each DBN group. A day is "active" if anything was recorded (same rule in the page and `src/board.ts`). Quran and
  adhkar are deliberately not ranked. Tests 72 + 44 + 21 pass locally.
  **Shipped 2026-12-01** (layout + summary + ranking): remote migration `0005`, Worker deployed, `sw.js` v10,
  commit `9a48793` pushed, claude.ai artifact republished, offline copy rebuilt.

- 2026-12-01 The user's own study sections (`state.sections`, ids `s_…`, view `view-sec`; deleting one moves its
  courses and tasks back to the general list) and collapsible blocks (`details.fold[data-fold]`, remembered in
  `localStorage['x5-fold']`; scripts use `X5Nav.fold(id, openByDefault)`). `sw.js` v11. Checked locally.
  **Shipped 2026-12-01**: Worker deployed, pushed, claude.ai artifact republished, offline copy rebuilt.

- 2026-12-02 Packages 1-3 from the ideas list: custom habits (daily / chosen days / N a week / several a day), rest days
  of the week + one freeze a week (a streak is never broken by them; `dayStreak()` in the page and `stats()` in
  `src/board.ts` must stay the same), motion (confetti when the day is done, haptics, tick pop, count-up, swipe a task
  to tick it; all off for reduced motion), icon shortcuts + app badge, exams with a daily need, weekly review + week
  goal, focus forest (a tree per timer session, wilts if stopped early), group weekly goal, cheers, shared khatma.
  Migration `0006`, `sw.js` v12. Checked locally (browser scripts + 46/25/44/72 server checks).
  **Shipped 2026-12-02**: remote migration `0006`, Worker deployed (`sw.js` v12), pushed, claude.ai artifact republished, offline copy rebuilt.

- 2026-12-03 **Postpone + carry-over**: tasks «أجّل» (counts `todo.pp`), Today rows «لبكرة» (`state.skip`, never a miss),
  «من أمس» row for a chosen-days habit missed yesterday.

- 2026-12-03 **Tasks are editable** (tap the title or «عدّل»: same sheet as new task) and have a note + repeat (daily/weekly/monthly:
  ticking a repeating task creates its next turn once, `spawned`). `sw.js` v17; v18-v21 = button template (see Design). He wants the app used for real tasks and
  scheduling: add what is missing (ideas: subtasks, time of day for a task, week view, tags).

## Open / next

- **Parked by him (2026-12-03, "advanced, later"):** subtasks, time of day for a task, week view, task tags. Don't start unless he asks.

- (done 2026-12-03, see log) postpone, carry-over, notifications. Possible next: let him pick the reminder times
  (fixed in `SLOTS` in `src/push.ts`), a "snooze" action on the notification, check on iPhone after Add to Home Screen.
- 2026-12-03 Web Push was built and shipped, then **removed the same day** at his request: reminders are now **in-app**
  (cards at the top of اليوم, computed from state by hour; «تمام» hides one for the day via `state.skip['n_…']`).
  Migration `0008` drops `push_subs`; secret `VAPID_JWK` to delete; cron removed. Morning/evening/sleep adhkar can
  **never be postponed** (`NO_POSTPONE` in the page): tomorrow is a new day for them.
- 2026-12-03 **Share packs** (migration `0008`, `src/shares.ts`, `public/share.js`, `sw.js` v16): link `/?pack=CODE`;
  receiver previews, ticks what to take, it is appended to their plan. Tests 72+44+46+25+10 pass locally.
  Program default start = Friday 2026-12-04.
- **Shipped 2026-12-03 (remote 0008 applied, VAPID_JWK deleted, Worker deployed):**
  pushed, artifact republished, offline copy rebuilt.**

- 2026-12-08/09 Family workspace replaces the outing/ranking group interface: per-person education profile, weekly summary,
  daily study log visible to managers only with separate member consent, family-assigned tasks with owner/admin controls, a lasting star per task completed, and a shared list of study material names (no file attachments).
  Existing groups,
  outings, ranking, khatma and their records remain in D1; their UI scripts are no longer part of the app shell. Migration `0009`
  adds family profiles; `0010` adds assigned family tasks; `0011` replaces file metadata with family material names; `0012` adds daily logs with opt-in manager visibility and task-star awards. `public/family.js`; service-worker cache `x5-v23`.
  Core family features were deployed on 2026-12-09; apply `0012` and redeploy for daily logs and stars. No extra object-storage binding is needed.

- 2026-12-09 Account management: public self-signup is closed; the superadmin creates approved users and sets/resets their password (PBKDF2 hash only; reset revokes sessions). Admin dashboard shows last activity, weekly Quran page totals/goal, morning/evening adhkar days and active days, without exposing raw personal progress. New basic accounts start with default adhkar and Quran goal 2 pages/day (users can raise it). Migration `0013` adds `last_active_at`; `public/admin.js`, `public/sync.js`; cache `x5-v24`.

- 2026-12-09 Recurring family plan: managers can assign one-off tasks, daily routines, or routines on selected weekdays; daily check-ins show only on scheduled dates, with one lasting star per task/day. Migration `0014`; `src/family.ts` and `public/family.js`.

- 2026-12-09 Direct sign-in gate: visitors without a valid session see the login dialog immediately; it cannot be dismissed until authentication succeeds. Existing valid sessions are checked and continue into the app. Signup remains admin-only. `public/sync.js`; cache `x5-v26`.

- 2026-12-09 Family study management: weekly timeline filtered by member and subject; family tasks can be assignments or exams with upcoming / in-progress / done states and up to 12 checkable steps; each account chooses its in-app reminder time; family managers see a weekly aggregate report, with personal study time shown only under separate daily-log consent. Migration `0015`; `src/family.ts`, `public/family.js`; cache `x5-v29`.

- 2026-12-09 Fresh basic accounts now open with Quran and adhkar as the daily focus; empty course/book prompts and empty vocabulary cards are hidden, while existing user data remains available. Family manager's study profile is optional and collapsed. X5 palette refreshed with midnight navy, warm paper light theme, ember coral, and teal progress; cache `x5-v30`.

- Ideas offered for DBN, not chosen yet: shared khatma, a weekly group goal, a "well done" button on the ranking.
- Forgot-password: needs email sending (custom domain + Cloudflare Email, or Resend). Until then he can
  switch accounts off/on but not reset passwords.
- Group challenges: shared khatma (split 30 juz); maybe a weekly goal for the whole group.
- Custom domain (would also give a nicer URL than `x5-study.x5-study-pwa.workers.dev`).
- Possible later: move the page to React/TypeScript; write the API again in NestJS + PostgreSQL as his learning project.
- The Figma file "X5 Plan — Colours" in his drafts is empty and can be deleted.

- 2026-12-09 Approved family visual identity implemented: forest green #315f4d, paper #f4f5f2, Tajawal, rounded X5 mark and regenerated PWA icons. Light default, explicit persisted dark toggle. Real family overview, member grid, collapsible sections/forms/reports and calendar days (today expanded); per-space fold state survives navigation and refresh within the session. Sidebar sub-navigation limited to active section. Backend local checks: family 60/60; admin 17/17. Desktop/mobile light/dark inspected. Cache v31.
- 2026-12-12 Family rewards: individual star ledger (5 earned stars/day cap across study, tasks/routines and on-time prayers), 10 new Syrian pounds per star, manager-configured Friday-to-Thursday prayer times with 30-minute Fajr and 25-minute defaults for other prayers, shop gifts/cash/credit and manager-approved requests, plus a separate family comparison/results screen. Migration `0016`; `src/family.ts`, `public/family.js`; cache v32. Verify new accounts start with their own zero balance and appear on the family comparison board.
- 2026-12-12 Family course catalog: default English and Islamic foundations programs, individual member requests, manager in-app request notice and approval, per-member enrollment, ordered lessons, and manager-provided HTTPS video links. Separate interactive family results chart switches between stars and on-time prayer rate, with selectable member detail. Migration `0017`; `src/family.ts`, `public/family.js`; cache v33.
- 2026-12-12 Progress sharing: regular family members always share a limited progress summary; the server enforces the rule. Managers can opt in or out for their own summary. Education profile and detailed daily logs each have separate opt-in controls. Migration `0018`; `src/family.ts`, `public/family.js`; cache v34. Local family checks: 97 passed.
- 2026-12-13 Sensitive family actions require a separate confirmation password. The superadmin changes it under Tools > Settings; only a salted PBKDF2 hash is stored in D1. Group creation/deletion, member removal, role changes and ownership transfer verify the password server-side. Migration `0019`. Visual refresh adds page transitions, responsive card feedback, and a star celebration for earned family stars; cache v36.
- 2026-12-13 Mobile layout fix: removed header backdrop filter that made the fixed add button position relative to the header; the button now anchors above the bottom navigation. Family-space cards become full-width horizontal rows on small screens; More tiles are more compact. Cache v38. On the family-space list, the inline create form is the sole create action; the detail screen keeps its add-member button.
- 2026-12-13 Focus forest: replaced the tiny round crown that looked like a mushroom with a layered evergreen; the timer starts at a readable size and still grows as focus time passes. Cache v39.
- 2026-12-13 Fernly-style shell: light gray workspace canvas, white rounded sidebar and cards, green hero metrics, clear page headings, rounded controls and floating mobile navigation. Applied to the existing planner and family views; real data, API and permissions remain in use. Cache v40.
- 2026-12-14 Account and sign-in action redesign: the account dialog groups sync, password, sign-out and deletion into full-size icon buttons; the login gate uses a branded green card. Secondary links in the planner use visible pill controls. Cache v41.
- 2026-12-14 Family usernames: manager sets a unique login name; legacy email logins remain valid. Only the family owner can invite. Reward requests remain private to the requester and family managers, now with a pending notice. Family creation is collapsed behind a button; comparison uses selectable member cards. Courses fold open with labelled video controls, Zad is requestable via the family course catalog for basic accounts. A home focus timer keeps its state across reloads and offers optional generated focus audio. Cache v42, migration 0020.
- 2026-12-14 Auth and family polish: startup waits for `/api/me` behind a neutral splash so returning users do not see a transient login dialog. The header uses explicit grid columns and right-aligned full-width brand lines to align logo, name/status, theme, and account on phone and desktop. Family navigation buttons have visible card surfaces; owners see direct shortcuts for renaming a space and promoting members to supervisors. The redundant floating member-profile button was removed from the family screen. A visual check found a later body stylesheet overriding the family controls; more specific selectors fixed that. Cache v46.
