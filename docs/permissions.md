# X5 Plan — roles and permissions

Every rule below is enforced by the server (`src/worker.ts`, `can()`), not by hiding buttons.
The app only hides what you are not allowed to do; the server refuses it anyway.
`scripts/test_permissions.mjs` checks each "no" below against a running server.

## Account roles (whole app)

| Role | Who | How you get it |
|---|---|---|
| `superadmin` | the app owner only | set directly in the database; there is no API that grants it |
| `user` | everyone else | default at sign-up |

Nobody can change their own or anyone else's account role through the app.

## New accounts wait for approval

A new account is created **waiting**. Until the app owner approves it in "الإدارة", it can only read and edit its own
profile, change its password or delete itself; everything else (groups, invites, sync) is refused with `pending_approval`.
The app still works on that device offline, and what was done is uploaded after approval.

| Action | Who |
|---|---|
| Approve a waiting account | superadmin only |
| Reject a waiting account (deletes it) | superadmin only; an approved account can't be rejected, only switched off |
| Approve yourself | nobody |

## Group roles (per group)

| Role | Who |
|---|---|
| `owner` | the person who created the group (exactly one per group) |
| `admin` | members the owner promoted |
| `member` | everyone who joined with an invite |

## What each role can do

| Action | member | admin | owner | superadmin (not in the group) |
|---|---|---|---|---|
| See the group, members' names and colours | yes | yes | yes | no |
| See members' emails | no | no | no | no |
| See anyone's personal progress | no | no | no | no |
| Rename the group | no | yes | yes | no |
| Create / revoke invite links | no | yes | yes | no |
| Remove a **member** | no | yes | yes | no |
| Remove an **admin** | no | no | yes | no |
| Remove the **owner** | no | no | no | no |
| Make someone admin / back to member | no | no | yes | no |
| Hand ownership to another member | no | no | yes | no |
| Delete the group | no | no | yes | no |
| Leave the group | yes | yes | after handing ownership | — |
| See the group's activity log | no | yes | yes | no |

## لمّات (group plans)

Only members of the group can see a plan or act on it; anyone else gets "not found".

| Action | any member | organiser (who started it) | group admin / owner |
|---|:-:|:-:|:-:|
| Start a plan | yes | — | yes |
| Vote (planning only), say coming / maybe / not, comment | yes | yes | yes |
| Suggest a place or time (planning only) | yes | yes | yes |
| Remove an option | only one they added | yes | yes |
| Add an item to bring | yes | yes | yes |
| Take an item | for themselves only | + free anyone's | + free anyone's |
| Remove an item | only one they added | yes | yes |
| Record a payment | always as "I paid" (no paying in someone else's name) | yes | yes |
| Remove a payment | only their own | yes | yes |
| Delete a comment | only their own | only their own | yes |
| Rename, set place and time, cancel, reopen, delete the plan | no | yes | yes |

Costs are split equally between those who said they're coming and those who paid; the app only does the sums,
no money moves.

The "next لمّة" card on the Today screen (`GET /api/outings/next`) only looks inside groups you belong to, and skips
plans you answered "no" to and cancelled ones.

## الترتيب (group ranking)

| Rule | |
|---|---|
| Taking part | off by default; each member switches it on or off for themselves, per group (nobody can do it for them) |
| Seeing the ranking | only members who take part; others see just how many take part |
| What is shown | name, colour, streak, active days, lessons, focus minutes, reading pages (last 7 days) and last sync time |
| Never shown | task texts, book names, courses, Quran pages, hifz, adhkar, email |
| Leaving the group | forgets the choice |

The numbers are computed by the server from each member's synced progress (`src/board.ts`).

### Weekly group goal and cheers (part of the ranking)

| Rule | |
|---|---|
| Who sets or clears the weekly goal | the group's owner and admins; it repeats every week (Saturday to Friday) until changed |
| What it measures | one of: focus minutes, lessons, reading pages, active days, added up over the members who take part |
| Who sees its progress | members who take part; others see only the target |
| Cheers ("عاشت إيدك") | only between two members who both take part; never to yourself; one per person per day, at most 10 a day; nobody can cheer in someone else's name |

## ختمة جماعية (shared khatma)

| Action | any member | group admin / owner |
|---|---|---|
| See a khatma and who took which part | yes | yes |
| Start a khatma (at most 3 open at once) | no | yes |
| Take a free part for yourself (at most 5 unfinished at once) | yes | yes |
| Give back your own unfinished part | yes | yes |
| Free a part somebody else took but has not finished | no | yes |
| Mark a part finished | only the person who took it | only the person who took it |
| Delete a khatma | only if they started it | yes |

Finished parts can't be given back. When all 30 are finished the khatma is marked complete (undoing a part reopens it).

## التنبيهات (Web Push)

- Opt-in per device, only for a signed-in, approved account. Each device row (`push_subs`) belongs to one account.
- You can only read, test or remove subscriptions of your own device; someone else's endpoint answers "not found".
- Only `https://` endpoints are accepted; at most 10 devices per account; kinds are limited to adhkar, wird, tasks, exams.
- A Cron Trigger (every 15 minutes) reads the account's synced progress and sends only what is still left to do, once
  per slot per day (6:00/17:00/22:00 adhkar, 20:00 wird, 8:00 tasks, 18:00 exams, in the device's time zone).
- Messages are encrypted for the device (RFC 8291) and signed with VAPID; the private key is the Worker secret `VAPID_JWK`.
- Dead subscriptions (404/410 from the push service) are deleted automatically.

## Accounts

| Action | Who |
|---|---|
| Change own name, colour, password | the account itself |
| Delete own account (asks for the password) | the account itself; a group owner must hand over or delete their groups first |
| Delete or change another person's account | nobody |
| Switch an account off (it can't sign in) | superadmin only; never another superadmin or themselves |
| Personal study plan | private to each account; new accounts start with an empty plan, not the owner's program |

## Limits

- Every invite link is unique (16 random characters) and works **once**; the server claims the use before adding the
  member, so two people opening the same link at the same moment can't both get in. It may name who it is for,
  expires after 1–30 days (default 7) and can be revoked. A `max_uses` sent by the app is ignored.
- One person can own at most 10 groups; a group holds at most 50 members.
- Every change in a group (join, leave, remove, role change, invite, rename, ownership) is written to the group's activity log.
