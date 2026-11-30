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
