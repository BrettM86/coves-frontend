# PRD: Web community moderator tools

Repo: coves-frontend (web only). Status: approved by Bretton 2026-11-28; built by /prd-loop on prd/prd_web_community_moderators.
Base: local `main` at 6f8f1b11, which holds the admin web moderation tools (`docs/PRD_WEB_MODERATION_TOOLS.md`); `main` at 72698e03 has since been merged into the branch.
Backend: `~/Code/coves` main. Community moderators landed in f56fa8ba (2026-11-21) and are deployed. This PRD is requirement R7 of backend `docs/PRD_COMMUNITY_MODERATORS.md`; that document and `docs/MODERATION.md` are the behavior reference.
Contract sources: lexicons under `~/Code/coves/internal/atproto/lexicon/social/coves/` (`community/`, `moderation/getCommunityState.json`, `moderation/defs.json`, `notification/defs.json`, `actor/getViewerAuthority.json`). Read the lexicon for exact field names and errors; the tables below are a summary.

## 1. Summary

A community's owner and moderators can moderate it from the web: remove and restore posts and comments, ban and unban accounts, manage the moderator team, work the report queue, and read the community's modlog. The admin tools already on main stay as they are. Community actions use a separate set of endpoints with the same request pattern, so the admin action logic and modal are generalized to take an authority, and the rest is new UI.

## 2. Product decisions

Decided by the backend PRD (not reopened here): two roles, owner and moderator; invite then accept; moderators are named publicly in the roster and the modlog; roles work only in communities this instance hosts; instance admins can take any community action ("admin acting"); no moderator NSFW marking; no removing an account's content when banning it.

Decided for this PRD (approved by Bretton 2026-11-29; see § 9):

1. Who can act is read from the server, never inferred: per item `viewer.communityModeration`, per community `viewer.role` and `viewer.communityModeration`. Show only the listed actions.
2. Community actions live in the same post and comment menus as the admin actions.
3. When both `viewer.moderation` and `viewer.communityModeration` list the same action, the menu shows one item and the confirmation modal asks which authority to use.
4. One moderator area per community under `/c/<handle>/settings`, replacing the unmigrated Lemmy pages that 404 today.

## 3. Contracts

### What the viewer may do

- `postView.viewer.communityModeration`: `remove`, `restore`, `ban-author`. Same field on comment views. `removedPost.viewer.communityModeration`: `restore`. Omitted when there are none. `ban-author` is omitted when the author holds a role.
- `community.get` `viewer.role` (`owner` | `moderator`), `viewer.invitation` (`{id, role, expiresAt}`), `viewer.communityModeration`: `ban-account`, `unban-account`, and for the owner or an admin `grant-role`, `remove-role`, `transfer-ownership`.
- `actor.getViewerAuthority`: adds `hasCommunityRole`.
- `postView.communityRemoval` `{code, reason?}`: served only to the post's author.

### Actions

Every action: read `moderation.getCommunityState` (`subject` = post or comment AT-URI, or a DID with `community`), take `version`, send one procedure with `expectedVersion` and a fresh `idempotencyKey` (reused only when retrying the same submission).

| Procedure                                         | Input                                                 | Notes                                                               |
| ------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------- |
| `community.removePost`, `removeComment`           | `subject` (AT-URI), `code`, `reason?`                 | `reason` is shown to the author and in the modlog. No private note. |
| `community.restorePost`, `restoreComment`         | `subject` (AT-URI)                                    | No reason.                                                          |
| `community.banAccount`                            | `community`, `subject` (DID), `reason?`, `expiresAt?` | Reason is shown to the banned account.                              |
| `community.unbanAccount`                          | `community`, `subject` (DID)                          |                                                                     |
| `community.inviteModerator`, `offerOwnership`     | `community`, `subject` (handle or DID)                | Roster version. Returns `invitationView`.                           |
| `community.removeModerator`                       | `community`, `subject` (DID)                          | Roster version.                                                     |
| `community.resignModerator`                       | `community`                                           | Roster version. Owner gets `OwnerMustTransfer`.                     |
| `community.acceptInvitation`, `declineInvitation` | `invitation` (id)                                     | `expectedVersion` = `rosterVersion` from `listViewerInvitations`.   |
| `community.dismissReports`                        | `community`, `subject` (AT-URI), `idempotencyKey`     | No version.                                                         |

Removal codes: `rule-violation`, `spam`, `off-topic`, `illegal-content`, `harassment`, `doxing`, `moderator-discretion`. `author-banned` is accepted by the server but not offered in the picker.

Content and ban outputs: `{uri, version, actionId?, alreadyApplied}`. Roster outputs: `{community, subject, version}`.

Errors to handle, with the same UI treatment as the admin tools where the name matches: `StateConflict` (reload state, confirm again), `IdempotencyConflict` (new key), `ModerationUnavailable` (retry with the same key), `RateLimitExceeded` (say so, retry later), `Forbidden` (role lost: drop the action, reload the item), `PostNotFound` / `CommentNotFound`, and for the team flows `AccountNotFound`, `InviteeHasRole`, `InviteeNotModerator`, `InviteeBanned`, `InvitationNotFound`, `InvitationLapsed`, `InvitationNotOpen`, `InvitationStale`, `CannotRemoveOwner`, `RoleNotFound`, `OwnerMustTransfer`. Each gets its own message.

### Reads

- `community.getModerators(community)` → `{owner?, moderators[]}` of `{subject, role, createdAt}`. Public. Empty for communities not hosted here.
- `community.getActorRoles(actor)` → roles per community. Public.
- `community.listInvitations(community)` → pending invitations. Owner and admins only.
- `community.listViewerInvitations()` → the caller's invitations, each with `rosterVersion`.
- `community.listBans(community, limit, cursor)` → `{subject, uri, cid, reason?, expiresAt?, createdAt?, indexedAt, active}`. Owner, moderators, admins.
- `community.listReports(community, limit, cursor)` → one entry per reported subject: `subject`, `subjectType`, `post` or `comment` view (or `postState` / `commentState` saying why not), `reasons[]`, `reportCount`, `firstReportedAt`, `lastReportedAt`. No reporter identity.
- `moderation.listActions`: already used by `/modlog`. New for community work: actions `grant-role`, `remove-role`, `transfer-ownership`; account subjects (bans are `remove` / `restore` on an account DID with community scope); `adminActing`; `role`.
- Notifications: reasons `communityInvitation` (`community`, `author` = inviter, no `rootPost`) and `communityReport` (`community`, `reportCount`, no `rootPost`).

## 4. Requirements

### W1. Remove and restore with community authority

- Post and comment menus show Remove or Restore when `viewer.communityModeration` lists it. The community-removed post tombstone (`removedPost`) shows Restore when its viewer state lists it.
- Remove opens the confirmation modal with the removal code picker and an optional "Message to the author" text field (1000 graphemes). The modal says the message is shown to the author.
- Restore opens the modal with no reason.
- After an action the item updates in place exactly as the admin actions do: removed post → tombstone, removed comment → placeholder, restore reverses it, feed caches are evicted.
- Authority choice: when the same action is in both `viewer.moderation` and `viewer.communityModeration`, the modal shows a two-option choice, "Community" and "Coves admin". The reason picker, note field and submission follow the chosen authority. Default: Community when the viewer holds a role in that community, otherwise Coves admin. With only one list present there is no choice.
- A comment removed by both authorities offers a restore per decision in force.

### W2. The author's view of a community removal

When `postView.communityRemoval` is present (the viewer is the author), the post shows a notice: removed by the community's moderators, the code as readable text, and the moderator's message when there is one.

### W3. Bans

- "Ban author" in post and comment menus when `ban-author` is listed. The modal takes an optional reason (shown to the banned account) and a duration: 3, 7, 30, 90 or 365 days, or permanent. 7 days is preselected; permanent is never preselected.
- Moderator area → Banned accounts: `listBans` with pagination, each row showing the account, reason, expiry and whether it is still in force, with Unban on in-force bans. A "Ban an account" control takes a handle or DID.
- The ban and unban controls (the menu item, "Ban an account" and Unban) are shown only when `viewer.communityModeration` on the community lists `ban-account` / `unban-account`. The Banned accounts tab itself is open to everyone who reaches the moderator area (W10).
- `banAccount` can also return `SubjectHoldsRole`; it gets its own message (remove the role first).
- The banned account's view: when `community.get` serves `viewer.banned`, the community page shows a notice with `viewer.banReason` and `viewer.banExpiresAt` (or that the ban is permanent).

### W4. Community page

- A moderators list (owner first) from `getModerators`, each linked to its profile.
- A role badge when `viewer.role` is set.
- A pending invitation banner when `viewer.invitation` is set, with Accept and Decline. An ownership offer says what accepting does (the current owner becomes a moderator).
- A "Mod tools" link to the moderator area when the viewer has a role or any community action.
- "Moderated on <instance>" for bridged communities, in place of the moderators list.

### W5. Invitations in notifications

`communityInvitation` rows in the notifications list name the inviter and community and link to the community page with an `invitation` marker in the URL, where the banner handles Accept and Decline. The notification carries no invitation id and the server serves only pending invitations, so: when the page is opened through that link and `viewer.invitation` is absent, it shows "This invitation is no longer open" in place of the banner. When Accept or Decline returns `InvitationLapsed`, `InvitationNotOpen`, `InvitationNotFound` or `InvitationStale`, the banner is replaced by that error's message. Never an error page.

### W6. Team management

Moderator area → Team:

- Owner or admin (`grant-role`): invite by handle or DID; list pending invitations with their expiry.
- Owner or admin (`remove-role`): remove a moderator, with confirmation.
- Owner or admin (`transfer-ownership`): offer ownership to a moderator, with a confirmation that explains the transfer happens when they accept. The owner picks from the current moderators. A viewer who is an instance admin (`getViewerAuthority.instanceAdmin`, read independently of `viewer.role`) also gets a handle or DID input for any account (ownerless recovery). The server decides: an admin who holds a role in the community acts under that role, so an admin who is the owner is refused with `InviteeNotModerator` for a non-moderator, and that error's message is shown. No client-side workaround.
- A moderator: Resign, with confirmation.
- An ownerless community says so and tells the viewer an instance admin must assign an owner.

### W7. Community settings (owner)

Moderator area → General, shown when the community's `viewer.communityModeration` lists `grant-role` (the owner, or an admin): edit display name, description, avatar, banner, visibility, content warnings and external discovery through `community.update`. Replaces the 404 gate on `/c/<handle>/settings`. `moderationType` is not shown.

### W8. Report queue

- Moderator area → Reports: `listReports` with pagination. Each entry shows the reported post or comment (or why it cannot be shown), the reasons, the report count and when it was last reported. Actions: Remove and Dismiss. Remove is offered on every queued post or comment whatever its `viewer.communityModeration` says (Q13 option b): `listReports` serves subject views without it, only the owner, moderators and instance admins with community actions reach the tab, and the server authorizes the removal. Removal errors use the existing removal error mapping. Remove here always uses community authority (the W1 community flow with no authority choice), because only a community removal resolves the entry; the entry leaves the queue after it. An instance removal is made from the item's own menu.
- `communityReport` notification rows show the community and the open count, and link to that queue.

### W9. Modlog

- `/modlog` renders the new entries: bans and unbans (account subject), role granted, role removed, ownership transferred, with the role named. Entries with `adminActing` say a Coves admin acted for the community.
- The moderator area links to `/modlog?community=<handle>`.

### W10. Moderator area shell

`/c/<handle>/settings` with tabs General, Banned accounts, Team, Reports, and a Modlog link. A tab is shown only when the viewer may use it. A viewer with no role and no community action gets the standard not-found page. Signed-out viewers are sent to log in.

## 5. Out of scope

Mobile. Moderator NSFW marking. Removing an account's content on ban. Rules management, locks, pins. Moderating bridged communities. A global "communities I moderate" page (the role badge and Mod tools link are the entry points). Backend changes. Production Caddy allowlist changes for the new routes (ops; listed in § 8).

## 6. Design

Reuse the admin tools' modal, toasts and menu grouping. New surfaces (moderator area, community-page roster, banners) follow the existing settings and community page patterns and the tokens in `src/app.css`. Each chunk that adds a new surface reports screenshots for review.

## 7. Testing

- Unit and browser component tests for the action logic, modal modes, menus, loaders and each page, as the admin tools have.
- SSR tier for the moderator area's access rules and the community page roster.
- Live check per the repo profile on the local stack with real accounts: an owner, a moderator, an ordinary member and an instance admin, in a community hosted on the local instance. Remove and restore a post and a comment, ban and unban, invite and accept, transfer ownership, dismiss a report.

## 8. Acceptance

- A moderator sees only the community actions the server lists; a member and a signed-out viewer see none.
- Every action in § 3 works end to end with confirmation, handles each listed error, and updates the screen in place.
- An admin who can act under both authorities chooses one per action, and the request goes to the matching endpoint.
- The owner can invite, remove and transfer; a moderator can resign; an invitee can accept or decline from the community page.
- The report queue lists, removes and dismisses.
- `/modlog` shows every community action type with readable text.
- `pnpm run ci` green.
- Deploy note: production Caddy must route the new `social.coves.community.*` procedures and queries and `social.coves.moderation.getCommunityState` to the AppView.
- Deploy note: production Caddy caps proxied POST bodies at 1 MB, and `community.update` carries base64 avatar and banner in JSON. It needs an `@update_community_body` matcher for `POST /api/proxy/xrpc/social.coves.community.update` with `max_size` about 4,200,000, excluded from `@default_body`. Without it an avatar or banner over about 750 KB gets a 413.

## 9. Open questions

Resolved (Bretton, 2026-11-29):

- Q1. The report queue (W8) is in this round.
- Q2. Community settings editing (W7) is in this round.
- Q3. Authority choice default (W1): Community when the viewer holds a role in the item's community, else Coves admin.
- Q4. Ban durations (W3): 3, 7, 30, 90 and 365 days, plus permanent. 7 days is preselected; permanent is never preselected.
- Q5. Moderator area at `/c/<handle>/settings` with tabs (W10).
- Q6. Post and comment views carry only `viewer.communityModeration`, not the viewer's role, so the Q3 default needs another read: when both authorities apply, the dialog looks up the viewer's role with `community.getActorRoles(actor = viewer DID)`.

Resolved (Bretton, 2026-12-05):

- Q13. `social.coves.community.listReports` returns post and comment views with no `viewer`. Option (b): the Reports tab offers Remove on every queued post or comment and lets the server refuse (W8). The tab is reachable only by the owner, moderators and instance admins with community actions (the server authorizes each removal), and the queue already excludes author-deleted and community-removed items.

Open:

- Q12. After a Coves admin removal in a hosted community, the Restore dialog offers "Act as" and defaults to Community, because the instance-written mirror record is served as a community removal. Options: the backend stops listing community `restore` for inherited mirror records, or serves each source's origin so the web can default to Coves admin. Does not block.
