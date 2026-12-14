# X5 Plan — roles and permissions

Every rule below is enforced by the server (`src/worker.ts`, `can()`), not by hiding buttons.
The app only hides what you are not allowed to do; the server refuses it anyway.
`scripts/test_permissions.mjs` checks each "no" below against a running server.

## Account roles (whole app)

| Role | Who | How you get it |
|---|---|---|
| `superadmin` | the app owner only | set directly in the database; there is no API that grants it |
| `user` | everyone else | created by the superadmin |

Nobody can change their own or anyone else's account role through the app.

## Account creation and passwords

Public self-sign-up is closed. The superadmin creates and approves accounts in "الإدارة" and sets an initial password.
Passwords are stored as salted PBKDF2 hashes; the superadmin can set a new password, which revokes all sessions for that user.
Any older waiting accounts still need approval or rejection as before.

| Action | Who |
|---|---|
| Approve a waiting account | superadmin only |
| Reject a waiting account (deletes it) | superadmin only; an approved account can't be rejected, only switched off |
| Approve yourself | nobody |
| Create a new account | superadmin only; immediately approved |
| Reset another user's password | superadmin only; never another superadmin |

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
| See anyone's full plan, tasks or notes | no | no | no | no |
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

## برنامج العيلة

The family workspace uses a private group as its invitation boundary. A family member has a separate account and keeps their
personal plan private. Owners and admins can invite members, assign family tasks, edit them and delete them. Every member can
see only the tasks assigned to them; they can mark those tasks done or reopen them, but cannot change the title, assignee or due date.
Owners and admins can see the assigned tasks and their completion state.

| Action | member | admin | owner |
|---|---|---|---|
| Read or edit own education profile | yes | yes | yes |
| Choose whether to share own profile and weekly study summary | yes, for self only | yes, for self only | yes, for self only |
| See a member's profile and weekly summary | only when that member opted in | only when that member opted in | only when that member opted in |
| Record personal daily study progress | yes, for self only | yes, for self only | yes, for self only |
| Choose whether to share daily study details with managers | yes, for self only | yes, for self only | yes, for self only |
| See a member's daily study details | only when that member opted in | only when that member opted in | only when that member opted in |
| Earn a lasting star | one per one-off task, or each routine/day completed | same | same |
| See a member's private plan, task titles, notes, books or course data | no | no | no |
| Assign, edit or delete a one-off or recurring family task | no | yes | yes |
| Change an assigned task between upcoming, in progress and done | own assignments only | any family assignment | any family assignment |
| Check or reopen task steps | own assignments only | any family assignment | any family assignment |
| View the family week and filter by member or subject | own assignments only | all family tasks | all family tasks |
| View the weekly family report | no | yes | yes |
| Choose own in-app reminder time | yes | yes | yes |
| List study material names in this family space | yes | yes | yes |
| Add a study material name | yes | yes | yes |
| Delete a material name | own entries only | any entry | any entry |

Regular members always share the limited weekly progress summary; the server enforces this. Owners and admins can choose whether
to share their own summary. Education profile fields have a separate optional sharing control. Daily study details use separate consent; the member can see their own log, while admins and owners see only entries from members who opted in.
Turning off daily sharing hides prior entries from managers without deleting them. The summary contains
only totals: active days, focus minutes, course count, open and overdue personal tasks, and upcoming exam count. The server never
returns the member's personal task titles or notes through the family API. Family-assigned tasks are separate from that private plan.

Recurring routines may be daily or on selected weekdays. Members see only routines assigned to them, and can check off only
the routines scheduled for the current day. A one-off task earns one lasting star; a routine earns at most one star per member
per scheduled day, even if it is checked off more than once. Reopening today's routine removes its check-in but does not erase
the earned star.

Family tasks can be categorized as a general task, assignment/project, exam, or habit. One-off tasks use upcoming, in-progress,
and done states; recurring habits use daily check-ins. Managers may add up to 12 steps to an assigned task. Weekly reports show
assigned task totals, overdue counts, routine check-ins, and daily study totals only for members who enabled daily-log sharing.
Reminder time and enablement are private account preferences. In-app reminders appear while the site is open; they do not send
push notifications.

Study material names and subjects are visible to all members of that family space. Each member can delete names they added;
family owners and admins can delete any entry. Actual documents are stored and organised separately by the family.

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

## برنامج مشارَك (share packs)

- Any approved, signed-in account can make a pack from its own habits, adhkar and books (max 20 packs per account).
- The server stores a cleaned snapshot (known fields only, length limits), never progress. The link/code is the secret:
  anyone approved who has it can preview it (they see the owner's display name, not the email) and add it to their own plan.
- Adding is done in the receiver's app: it only appends, skips duplicates, never changes or deletes what they have.
- Only the owner can list or delete their packs. Unapproved accounts get 403; a link opened while signed out is kept
  and opens after sign-in/approval.

## Accounts

| Action | Who |
|---|---|
| Change own name, colour, password | the account itself |
| Delete an account | superadmin only, from Users, with the action confirmation password; a group owner must hand over a group with members first |
| Reset another person's password | superadmin only; invalidates all of that person's sessions |
| View and end active sessions | account owner sees and can end their other sessions; superadmin can see and end sessions of any account from Users; the current session uses Sign out |
| Create a user directly in a family space as member or supervisor | superadmin, only in a space they own; supervisor requires the action confirmation password |
| Switch an account off (it can't sign in) | superadmin only; never another superadmin or themselves |
| See last activity and weekly totals for Quran pages, morning/evening adhkar, and active days | superadmin only |
| See a user's family memberships, star balance, shop/course requests, and shared daily study entries in Users | superadmin only; family records require the superadmin to be a manager of that family space, and daily entries also require the user's sharing consent |
| See another person's study notes, task titles, or private plan | nobody through the admin dashboard |
| Personal study plan | private to each account; new accounts start with an empty plan, not the owner's program |

New basic plans include the default adhkar list and a two-page Quran daily target, which each user can increase. The admin
dashboard shows only aggregate religious and activity totals. Detailed daily study notes are visible to family managers only
after the member turns on the separate daily-log sharing option.

## Family stars, prayer schedule, and rewards

- Every active family member gets an individual star ledger and wallet. New accounts start at zero and use the same
  rules as existing members once they join the family space.
- Earned stars are capped at five per member per local day across study logs, family tasks/routines, and on-time prayers.
- The family owner/admin sets a prayer schedule per day for a selected Friday-to-Thursday week. Each prayer has its own
  adhan time and grace period; defaults are 30 minutes for Fajr and 25 for other prayers.
- Members can log each prayer once per day. Only logs within the configured grace period earn a star.
- A star is valued at 10 new Syrian pounds for cash/credit requests. Shop requests reserve their stars while pending;
  only family managers can approve or deny them, and a denial returns the reserved stars.
- The family comparison screen shows active members' weekly earned stars and prayer on-time totals. Reward requests are
  visible only to the requesting member and family managers.

## Family courses

- Every active family member can request an available course; only the family owner/admin can approve or deny requests.
- Approval creates an individual enrollment and reveals its ordered lesson plan. Video links are hidden from non-enrolled
  members; managers add or change course lessons and HTTPS video links.
- Managers see the pending request queue and an in-app notification while the family screen is open. No push notification
  or message is sent outside the website.

## Family progress sharing

- Every regular family member shares a limited progress summary with the family. The server enforces this even if a client tries to turn it off.
- Owners and admins can choose whether to share their own progress summary.
- Education profile fields and detailed daily study logs have separate, optional sharing controls. Detailed logs are visible to managers only after the member opts in.

## Limits

- Every invite link is unique (16 random characters) and works **once**; the server claims the use before adding the
  member, so two people opening the same link at the same moment can't both get in. It may name who it is for,
  expires after 1–30 days (default 7) and can be revoked. A `max_uses` sent by the app is ignored.
- One person can own at most 10 groups; a group holds at most 50 members.
- Every change in a group (join, leave, remove, role change, invite, rename, ownership) is written to the group's activity log.
