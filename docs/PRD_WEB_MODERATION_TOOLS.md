# PRD: Web moderation tools (public modlog + inline admin actions)

Repo: coves-frontend (web only; mobile is handled by another session).
Depends on: branch `tdd/moderation-read` (read-side handling: `ModerationView` types, `moderatedPost`/`removedPost` tombstones, `PostUnavailable`, comment placeholders). Build on top of it.
Backend: `~/Code/coves`. Moderation core is on main (e26f8e6). `viewer.moderation` and `social.coves.actor.getViewerAuthority` are on the unmerged backend branch `tdd/viewer-moderation` — build against the contract below; live QA needs that branch running.
Contract sources: Claude Doc "Coves Moderation: Client Handoff" (https://claude.ai/artifact/DXm5tFJh1U8NiHEvsY6icN), backend `docs/PRD_ADMIN_MODERATION.md`, lexicons under `internal/atproto/lexicon/social/coves/moderation/` and `.../actor/`.

## Product decisions (user, 2026-10-04)

1. Who can moderate: per item, `viewer.moderation` lists allowed actions; per viewer, `getViewerAuthority` → `{instanceAdmin}`. Never probe admin endpoints for Forbidden; never infer from a role flag.
2. Admin actions live inline in the existing post and comment action menus. No separate admin console for actions.
3. Admins review content from the modlog; no special "view removed content" viewer. Amended 2026-10-13: a modlog entry shows the removed title, text and link URL as plain text, muted and collapsed. The public log shows it except for IllegalContent/Doxing removals and gone subjects; removals only; a restore shows its removal's snapshot.
4. One top-level `/modlog` route, public. It shows admin removals now and community-moderator removals later. Admins get an Admin view of the same page (toggle) backed by `listAdminActions`. No separate `/admin` route.
5. Tombstones/placeholders stay as built in `tdd/moderation-read` (muted, community shown, author never shown; post page keeps the card).
6. Reference design: Photon's removed modlog, in fork history at `99c6374c^`: `src/routes/modlog/{+page.svelte,+page.ts,ModlogAction.svelte,item/ModlogItemCard.svelte,item/ModlogItemTable.svelte}` (`git show 99c6374c^:<path>`). Improve on it where reasonable; propose visual improvements in the loop report.

## Contracts

### viewer.moderation (per item, final)

- Tokens: `remove`, `restore`, `label`, `retract-label`.
- Live post without this server's NSFW label: `["remove","label"]`; with it: `["remove","retract-label"]` (never both label tokens).
- Live comment: `["remove"]`. Removed-comment placeholder: `["restore"]`. `moderatedPost` tombstone: `viewer: {moderation: ["restore"]}` (narrow `#moderatedPostViewerState`, no `saved`).
- Omitted for signed-out viewers and non-admins → no moderation menu items. Show only listed actions.
- On every read path: feeds (incl. Discover), threads/comments, getPosts, author feeds.

### getViewerAuthority

`GET social.coves.actor.getViewerAuthority` → `{ instanceAdmin: boolean }`. 401 AuthRequired when signed out; `false` for non-admins; 503 on session-store failure. Ignore unknown keys.

### Admin actions

Every action: `GET social.coves.moderation.getSubjectState?subject=<at-uri>` → `state.version`, `moderation`, `recordState` (`present|deleted|unavailable`), `currentSubject` (strongRef), `localRemoval` (`{serviceDid, actionId}`), `localLabels`. Then one procedure with `expectedVersion` = that version and a fresh `idempotencyKey` (reuse only when retrying the same submission). Returns `outcome` (`applied|unchanged`), new `state`, `action`. Refresh state before the next action.

| Procedure           | Required                                                              | Notes                                            |
| ------------------- | --------------------------------------------------------------------- | ------------------------------------------------ |
| removeContent       | subject (strongRef), expectedVersion, idempotencyKey, reason          | posts and comments                               |
| restoreContent      | actionId (from localRemoval), expectedVersion, idempotencyKey, reason | send reviewedSubject when recordState is present |
| labelContent        | subject, labelValue `nsfw`, expectedVersion, idempotencyKey           | posts only; reason optional                      |
| retractContentLabel | actionId (from localLabels), expectedVersion, idempotencyKey          | send reviewedSubject when present                |

All accept optional `privateNote` (≤1000 chars, admin log only). `reason` is one of six tokens `social.coves.moderation.defs#reason{Spam,Harassment,Doxing,IllegalContent,RuleViolation,ModeratorDiscretion}`.

Errors → UI: `StateConflict` (someone acted first: reload state, ask to confirm again); `ContentChanged` (author edited: show the new version); `IdempotencyConflict` (generate a new key); `UnsupportedReason`/`UnsupportedLabel`/`InvalidRequest` (client bug); `DecisionNotFound`/`InvalidDecision` (gone or not local: reload); `ModerationUnavailable` (temporary; retry).

After an action, the item on screen reflects the new state (removed post → tombstone, removed comment → placeholder, label → blur; restore/retract reverse it).

### Public modlog

`GET social.coves.moderation.listActions` — every removal and restore, newest first. Signing in changes nothing. Filters: `limit` (≤100), `cursor`, `subject`, `collection`, `action` (`remove|restore`; `label`/`retract-label` → InvalidRequest), `origin`, `authority`, `actor`, `community` (DID, handle, bare name or `name@instance`), `since`, `until`.

Entry: `ref.actionId`, `action`, `createdAt`, `actor.did` (resolve and show handle), `subject.uri`/`subject.cid` (link to the tombstone), `subject.communityDid`, `reason`, `reverses.actionId` (restore → the removal it undoes), `authorityDid`, `scope`, `origin` (always `local` for now). Unknown reason tokens and actions render with generic text. Missing `subject` (illegal content/doxing or their restores; erased author) is normal → render "subject hidden" (superseded by the approved 2026-10-15 redesign: a withheld subject says why, with reason-specific copy for doxing, illegal content, or "Not shown in the public log"). Hidden entries never appear under subject/collection/community filters.

`subject.rootUri` (comments only; absent on actions before 2026-10-13 and when the root post is hidden or gone): the thread's root post, so a comment entry links to its thread.

`contentSnapshot` `{title?, text?, linkUrl?, capturedCid}`: the removed content, rendered as plain text only (never HTML, markdown, a link or media). Present only while the subject is public (not hidden, not restricted) and not deleted by its author. IllegalContent removals, labels, retracts and restores carry none. A restore shows its removal's snapshot via `reverses.actionId`: the removal on the same page, or `listActions?subject=<restore subject.uri>&action=remove`.

### Admin log

`social.coves.moderation.listAdminActions`: same filters plus `actionId`; includes `label`/`retract-label`; each entry wrapped with `actorDid`, `privateNote`, `privateSubject` (the subject the public log hides, or the same subject with the `rootUri` the public log omits), and a top-level `contentSnapshot`, present whenever a snapshot row exists, including Doxing removals and author-deleted subjects. A restore's removal snapshot comes from the same page or `listAdminActions?actionId=<reverses.actionId>`. Admin-only (`getViewerAuthority.instanceAdmin`).

## Out of scope

Community moderators (the "[Removed by community moderator]" copy already exists read-side), federation/label publishing, mobile, production Caddy allowlist (ops: add the 7 `social.coves.moderation.*` routes plus `social.coves.actor.getViewerAuthority` to `@appview`).

## Acceptance

- An admin sees only the actions listed in `viewer.moderation` in post/comment menus; non-admins and signed-out viewers see none.
- Remove/restore/label/retract work end to end with confirmation (reason picker, optional private note), handle every error above, and update the item in place.
- `/modlog` lists public entries with filters and cursor pagination, links subjects (comments link to their thread), shows actor handles, reason text, removed text in a collapsed plain-text block, and "subject hidden" (superseded by the approved 2026-10-15 redesign: the removed text renders inline as plain text clamped to two lines, and a withheld subject shows reason-specific copy); admins can switch to the admin view with private notes, label actions and private subjects.
- `pnpm run ci` green; live QA against the local stack with the backend `tdd/viewer-moderation` branch (see memory local-moderation-admin-qa).

## Implementation notes

Built by /prd-loop on `prd/prd_web_moderation_tools` (base `tdd/moderation-read` 2f826efc; main d2580855 merged in as 1c0923e3).

### Chunks

- 01 admin action core — ad4595b5
- 02 admin action error recovery — 5cfc1df9
- 03 admin action confirmation modal — bcfd04d8
- 04 remove a comment from its menu — fb22d86e
- 05 remove a post from its menu — b35a43d8
- 06 restore core — bb8242fb
- 07 restore a comment from its menu — 5cde6ad7
- 08 restore a post from its tombstone — 55fa83e5
- 09 mark a post NSFW from its menu — 97a50fef
- 10 retract a post's NSFW label from its menu — 5d3f1733
- 11 public moderation log page — 949c1521
- 12 modlog subjects, actor handles and community names — c019dd21
- 13 modlog filters — 9a88aec2
- 14 modlog pagination and error states — 6977a94c
- 15 admin modlog view — 309c4f9e
- 16 admin modlog details — d14756b0
- 17 link comment entries to their thread and show removed content — e36b8b14
- Modlog redesign and post/comment menu regrouping (approved 2026-10-15 design) — f06dc956

### Interfaces and conventions

Admin actions (`src/lib/feature/moderation/`):

- Menu entries come only from `viewer.moderation`; it is never derived on the client. An absent field means no entries (backend main has no `viewer` field until `tdd/viewer-moderation` merges).
- Every procedure's `subject` (removeContent, labelContent) and `reviewedSubject` (restoreContent, retractContentLabel) is the on-screen strongRef `{uri, cid}` the admin viewed, never `getSubjectState.currentSubject`; the server's ContentChanged check depends on it. Only a `moderatedPost` tombstone (no cid) and a modlog row without a shown snapshot use `currentSubject` for restore. `getSubjectState` otherwise supplies only `expectedVersion`.
- A modlog restore sends `expectedActionId` (the row's removal; another current removal → DecisionChanged). When the row shows a removed-content snapshot it also sends `expectedCid` = that snapshot's `capturedCid` (`RestoreForm.expectedCid`, request field `expectedCid`): `reviewedSubject` is `{uri, cid: capturedCid}`; a present record whose `currentSubject.cid` differs sends nothing, and a server ContentChanged is not reread. Both return `EditedSinceRemoval` (no item, modal stays open, Confirm disabled, Cancel only; copy `moderation.adminAction.restore.{post,comment}.editedSinceRemoval`). A deleted or unavailable record skips the CID check and restores as before, without `reviewedSubject`. Menu and tombstone restores never send `expectedCid`.
- `admin-action.ts`: `AdminActionSubject` (cid optional; restore, retract) and `AdminActionStrongSubject` (cid required; remove, label). `create{Removal,Label,Restore,Retract}Submission<Item>({api, refresh})` → `{submit(form), retry()}`, one per modal open. Remove and label share `createStrongSubjectSubmission`; restore and retract share `createUriSubjectSubmission`. Also exports `validatePrivateNote`, `countNoteGraphemes`, `isDecisionChangedError` (DecisionNotFound/InvalidDecision → DecisionChanged).
- `AdminActionOutcomeCode` is one string union. `adminActionCodesKeepingModalOpen` and `adminActionCodesCarryingRereadItem` are hand-kept lists that the modal's message and `onRefreshed` tests iterate; add new codes to both where they apply. The modal's message map is `Record<OpenCode, string>`, so a new open code forces an i18n key.
- Any outcome other than `applied` maps to Unchanged. A refresh failure after `unchanged` also returns AppliedRefreshFailed, so its copy must not claim the action just happened. `RestoredStillUnavailable` wins over AppliedRefreshFailed, and its `item` is optional.
- Retry: after StateReadFailed `retry()` re-reads state then runs the procedure; after Temporary it replays the identical input and idempotency key. XrpcError 502/503/504, ModerationUnavailable and TypeError → Temporary; 500 → ActionFailed. The core has no in-flight guard and keeps the form by reference: the modal disables Confirm/Retry while loading and passes plain snapshots, not `$state` proxies.
- Logging is `log.error(message, errorName)` only. Never log or toast result/outcome objects; they can carry `privateNote`/`privateSubject`.
- `moderation.svelte.ts`: `AdminActionRequest<Item>` is a union on `mode` (remove, label, restore, retract), each arm with its own `subjectOf` and `onSettled` outcome type (`RemovalSettledOutcome`, `LabelSettledOutcome`, `RestoreSettledOutcome`, `RetractSettledOutcome`). `openAdminAction(request)`; `closeAdminAction(request)` closes only the current request. The modal mounts under `{#key modals.adminAction.request}` and snapshots the request at init, so callbacks are captured once. A non-settled failure arriving after its modal closed becomes an error toast; settled toasts belong to the opener.
- Restore reasons are the remove reasons minus Doxing and IllegalContent. Label and retract offer the same four.
- Each mode owns its AppliedRefreshFailed view: remove → placeholder/tombstone; restore → "Restored. Reload to see it."; label/retract → the on-screen post takes `result.state.moderation` (blur/unblur), never a tombstone.
- i18n: `moderation.adminAction.{remove,restore}.*` hold mode copy; remove's title and confirm are still the generic `moderation.adminAction.title`/`.confirm`.

Comments (`src/lib/feature/comment/`):

- Re-read after an action: `createCommentRefresh(api, rootPostUri)(subject)` in `comment-refresh.ts` calls `getComments({post, parentRkey, depth: 0})`; ignore `resp.post`. It rejects with `EmptyResponse` or `UriMismatch` (rkeys are client-chosen, so always compare the re-read uri). ParentNotFound (admin blocked the author) means "can't refresh", not "gone". Admin actions write the AppView DB directly, so the re-read is consistent.
- `normalizeComment(CommentView)` in `comments.svelte.ts` is used for both tree building and in-place replacement. `NormalizedCommentView.localState?: 'RestoredAwaitingRefresh'` is client-only and cleared by any re-read; use error-code fields like this, not booleans.
- `CommentActions.svelte` `refreshedComment(target)` is the uri-guarded in-place writer for remove and restore. A placeholder rebuilt without a server item uses record null, `deletionReason` 'author' when `recordState` is 'deleted', else 'moderator', and `viewer.moderation` [].

Posts (`src/lib/feature/post/`):

- Live re-reads must flow through `onPostRefreshed(targetUri, refreshed)`: `PostActionsMenu` → `PostActions` (required prop) → `Post.svelte` (writes `post` when URIs match, then forwards) → post page `refreshPagePost`. The menu unmounts before callbacks run, so writing from inside it does not work.
- `createPostRefresh(api)` in `post-refresh.ts` maps every `PostViewUnion` member: live → `live`; `moderatedPost` → `unavailable/moderated` with community and tokens; removed/blocked/notFound/unknown `$type` → `unavailable/<kind>` with no tokens; empty `posts`, a request failure or a uri mismatch rejects (AppliedRefreshFailed).
- `unavailablePosts` (`unavailable-posts.svelte.ts`, SvelteMap keyed by post URI) holds client-side tombstones. Write it client-only (module state is shared across SSR requests). It is cleared on profile change (`feed.svelte.ts`) and every `afterNavigate` (`src/routes/+layout.svelte`). Restore must delete the entry. `feeds.clear()` runs on every settled outcome.
- Post page `displayUnavailable` picks, in order: `unavailablePosts` entry → late unavailable → server `unavailable`; it drives the card, head title and Back header.
- `openPostRestore(uri, onRefreshed, community?)` in `post-restore.ts` opens restore with a URI-only subject. `PostUnavailable.svelte` takes `onRestore?` and `localState?`; `PostRestoreMenu.svelte` shows only when `viewer.moderation` includes `restore`. After a restore the post page reloads comments; results arriving after navigation are dropped.
- The comment permalink page (`.../comment/[commenter=actor]/[crkey]/`) follows the post page: its loader returns the unavailable post (kind, community, tokens) instead of a 404, and its `displayUnavailable` picks `unavailablePosts` entry → server `unavailable`. See Q4.

Modlog (`src/lib/feature/modlog/`, `src/routes/modlog/`). The redesign in f06dc956 replaced the chunk 11–17 controls and snapshot block; these notes describe the code after it.

- Client: `listActions`, `listAdminActions` (adds the label actions and an `actionId` param), `getViewerAuthority` in `src/lib/api/coves/client.ts`. `listActions` takes one exact `collection`: the Post control maps to `social.coves.community.postv2` only; legacy `social.coves.community.post` entries render as posts under All or `?collection=social.coves.community.post`. A raw `collection` param wins over `type`.
- `filters.ts`: `listActionsParamsFromQuery` is a strict allowlist (limit 50; empty values are absent); `listAdminActionsParamsFromQuery` adds the admin actions. The `actionId` URL filter was dropped in the redesign: no query parser reads it, `normalizePublicFilters` deletes it, and only `snapshots.ts` sends `actionId` to `listAdminActions`. `normalizePublicFilters` drops admin-only params and keeps `cursor`; `normalizeAdminToPublicFilters` also drops `cursor` (every Admin→Public transition). Every `with*`/`withoutFilter` helper drops `cursor`; a pagination link sets it itself. Dates are whole UTC days; the inclusive end is sent as the exclusive `until` (next UTC midnight); invalid or pre-1970 dates in the URL are ignored. `hasActiveFilters` keeps its own name list, separate from the allowlist. `moreFilterChips` lists the active More filters in toolbar order (content type, actor, date range).
- Toolbar (no native selects): an Action menu pill (kit `Menu`, options are `MenuButton role="menuitemradio"`); `ModlogCommunityPicker.svelte`, a pill that lists subscribed communities first, then searches (debounced; a failed subscribed list still offers search); and a More filters `Popover` with content type radios, a Moderator text input (leading `@` stripped), From/To dates, Reset and Done, and a count badge of active More filters. Active filters show as removable chips: type, moderator and date range from the popover, plus the URL-only `subject`, `origin`, `authority` and raw `collection` chips. Focus returns to the opening pill after a choice.
- `+page.svelte`: `query` is a writable `$derived` holding the pending query; controls go through `navigate()` (keepFocus, noScroll) and read `query`, not `page.url.searchParams`. Next is the exception: it is built from the committed URL plus `data.cursor` and hidden while `navigationPending`, because a cursor is valid only with the query that produced it. Next/Newest use default scroll and focus.
- `day-groups.ts` `groupModlogByDay`: entries group under Today, Yesterday or a date heading. The page groups in UTC on the server and on the first client render (so hydration matches), then in the viewer's time zone after mount. Unreadable timestamps go under "Unknown date".
- `+page.ts` returns `ModlogPageResult`, a union on `view`. Public: InvalidCursor (only when a cursor was sent) → one re-request without cursor and `noticeCode: 'CursorReset'`; InvalidRequest → `errorCode: 'InvalidFilters'`; ModerationUnavailable → error state; others rethrow. Admin: the same mapping, and Forbidden/AuthRequired fall back to the public log with `noticeCode: 'AdminAccessLost'`. `getViewerAuthority` runs on every signed-in load; a rejection means "not allowed" (AuthRequired silent, others logged by name). The backend accepts `origin=bogus` (200, empty); only subject/actor syntax errors are InvalidRequest.
- `subject.ts` `modlogSubjectView`: kind from the subject URI's collection (a `collection` filter does not change labels). Posts link via `postLink` with community name ''; comments link to `subject.rootUri` only when it parses and is a post collection. Unparseable URIs → kind `other`, unlinked; logs carry the error name only, never a URI.
- `names.ts`: `resolveModlogNames(client, actions, adminActions?, extraCommunityIdentifiers?)` does one getProfile per distinct actor DID (including admin `actorDid` and, in the admin view, the subject's author) and one getCommunity per distinct community (including `privateSubject.communityDid` and `extraCommunityIdentifiers`, a DID or handle such as the filtered community, resolved even when no entry is in it); a failed lookup leaves the raw DID shown. `runLookupBatches(lookups)` runs 8 at a time, never rejects, and returns `{failed, reasons}`; reuse it for new lookups. Names and restore snapshots resolve concurrently, so up to 16 lookups can be in flight.
- `snapshots.ts` `resolveRestoreSnapshots(client, 'public' | 'admin', ...)`: a restore's reversed removal is taken from the same page first, else public `listActions{subject, action: 'remove', limit: 100}` (only when the restore has a public subject) or admin `listAdminActions{actionId}`. The overloads keep admin entries out of the public resolver; the public view never calls `listAdminActions`. Keys are `` `${serviceDid} ${actionId}` ``, rebuilt by hand in `+page.svelte`.
- `restore-target.ts` `modlogRestoreTarget(entry, pageEntries)`: the post or comment an admin can restore from a removal entry (a comment needs its `rootUri` for the re-read), or undefined when the entry is not a post/comment removal, a restore on the page already reverses it, or the subject is absent. It drives the admin row's Restore button.
- `ModlogEntry.svelte`: a feed row (actor sentence with the actor linked like an @-mention, relative time, snapshot, reason chip, community/post context). `admin?` turns on admin mode (actor = `admin.actorDid ?? action.actor?.did`, "Private note", subject author, `privateSubject` used only when `action.subject` is absent, with the hidden-subject tag; the admin copy's `rootUri` is merged when it has the same uri). A withheld subject shows reason-specific copy (`routes.modlog.withheld.*`). Snapshot: restore → `reversedSnapshot`, admin → `admin.contentSnapshot`, else `action.contentSnapshot`, rendered only when title, text or linkUrl is non-blank. It renders inline (`ModlogSnapshot.svelte` was deleted): text interpolation only, no `{@html}`, no `<a>`, link URL as text, each part clamped to two lines (`line-clamp-2`). A "Show more"/"Show less" `<button>` (`aria-expanded`, `aria-controls` the preview; `routes.modlog.showMore`/`showLess`) sits below the box, outside the subject link, and appears only after the browser measures a clamped part as clipped (`scrollHeight > clientHeight`, on mount and window resize); server and first render are collapsed with no toggle. Expanded text is still plain text. In the admin view the shown snapshot's `capturedCid` pins Restore (see Admin actions).
- The `/modlog` link moved from the shell sidebar to the server sidebar, `src/lib/feature/instance/CovesSidebar.svelte`.
- i18n: `routes.modlog.*` (title, filters, empty, unavailable, retry, reversesRemoval, reversesLabel, privateNote, withheld, restore, serverAdmin, subject, verb, reason) and top-level `modlog.*` (cursorReset, adminAccessLost, adminViewUnavailable, view, invalidFilters, noMatches, clearFilters, pagination, filters, description, day).
- Tests: `tests/ssr/mock-upstream.ts` answers `listActions` (two canned entries; 400 InvalidRequest when `since` is after `until`; one just-after-midnight-UTC entry when `actor` is `MODLOG_DAY_EDGE_ACTOR`), `listAdminActions` (token a only, else 403) and `getViewerAuthority` (token a true, b false, else 401). Live dev data: mari is in the backend's `MODERATION_ADMINS`.

### Deferred review findings (open)

- 01 Unknown `outcome` strings map to Unchanged untested — `src/lib/feature/moderation/admin-action.ts`
- 01 No shape check on a malformed 2xx procedure response — `src/lib/feature/moderation/admin-action.ts`
- 01 Logs carry the error name only, no fields bag — `src/lib/feature/moderation/admin-action.ts`
- 01 Unchanged + refresh failure is reported as AppliedRefreshFailed — `src/lib/feature/moderation/admin-action.ts`
- 02 Code lists typed `readonly AdminActionOutcomeCode[]`, no narrowing — `src/lib/feature/moderation/admin-action.ts`
- 02 Core keeps the caller's form by reference, no snapshot — `src/lib/feature/moderation/admin-action.ts`
- 02 No in-flight guard in the core (modal-only) — `src/lib/feature/moderation/admin-action.ts`
- 02 `retry()` with nothing pending returns a synthetic ActionFailed `NothingToRetry` — `src/lib/feature/moderation/admin-action.ts`
- 02 IdempotencyConflict is never logged — `src/lib/feature/moderation/admin-action.ts`
- 02 Logs omit HTTP status and phase — `src/lib/feature/moderation/admin-action.ts`
- 03 Focus trap breaks when every modal control is disabled — `src/lib/ui/kit/modal/Modal.svelte`
- 03 Back navigation is simulated via the `open` flag in tests — `src/lib/feature/moderation/AdminActionModal.browser.test.ts`
- 03 Open/settled code partition is not expressed in types — `src/lib/feature/moderation/admin-action.ts`
- 03 Remove copy sits in the generic `moderation.adminAction.title`/`.confirm` keys — `src/lib/app/state/i18n/en.json`
- 03 No try/catch around `submit` — `src/lib/feature/moderation/AdminActionModal.svelte`
- 03 Private-note counter performance on a huge paste — `src/lib/feature/moderation/AdminActionModal.svelte`
- 04 AppliedRefreshFailed tombstone spreads the menu-open target, carrying a stale cid after ContentChanged — `src/lib/feature/comment/CommentActions.svelte`
- 04 Settle arriving after the comment slot detached — `src/lib/feature/comment/CommentActions.svelte`
- 04 Unchanged + refresh failure toast says "Comment removed" — `src/lib/app/state/i18n/en.json`
- 04 Named-error logging for comment re-read failures — `src/lib/feature/comment/comment-refresh.ts`
- 04 "Voted page literal node" (recorded without further detail) — `src/lib/feature/comment/` remove tests
- 04 `recoverConflict` arms Retry after a deterministic re-read failure (ParentNotFound, EmptyResponse, UriMismatch) that can never succeed — `src/lib/feature/moderation/admin-action.ts`
- 05 `afterNavigate` clear runs on same-URL navigation — `src/routes/+layout.svelte`
- 05 `afterNavigate` clearing of `unavailablePosts` has no test — `src/routes/+layout.svelte`
- 05 Dead moderated fallback on the post page — `src/routes/c/[handle=handle]/post/[owner=actor]/[rkey]/+page.svelte`
- 05 Post page looks up `unavailablePosts` by `value.params.postUri` — `src/routes/c/[handle=handle]/post/[owner=actor]/[rkey]/+page.svelte`
- 05 Redundant `targetUri` argument to `onPostRefreshed` — `src/lib/feature/post/actions/PostActionsMenu.svelte`
- 05 ContentChanged whose re-read is an unavailable post leaves Confirm disabled under "content changed" (Cancel only) — `src/lib/feature/post/actions/PostActionsMenu.svelte`
- 05 Post refresh failure log lacks detail — `src/lib/feature/post/post-refresh.ts`
- 05 Compact tombstone grid-area — `src/lib/feature/post/Post.svelte`
- 05 SSR-shared module map needs a note at the declaration — `src/lib/feature/post/unavailable-posts.svelte.ts`
- 05 Tombstone dropped when a feed row is recycled — `src/lib/feature/post/Post.svelte`
- 06 Restore reasons not an allow-list in the API types — `src/lib/api/coves/types.ts`
- 06 `isRestore` boolean flag in the URI-subject machine — `src/lib/feature/moderation/admin-action.ts`
- 06 `ProcedureFailure` has no discriminating tag — `src/lib/feature/moderation/admin-action.ts`
- 06 Hand-kept outcome code lists — `src/lib/feature/moderation/admin-action.ts`
- 06 Anonymous restore submission return type — `src/lib/feature/moderation/admin-action.ts`
- 06 Item-refresh failures show state-read/permission copy — `src/lib/feature/moderation/admin-action.ts`
- 06 InvalidRequest when `recordState` changes between read and restore — `src/lib/feature/moderation/admin-action.ts`
- 06 Spread order of `{...request}` in ModerationModals — `src/lib/feature/moderation/ModerationModals.svelte`
- 06 Every TypeError maps to Temporary — `src/lib/feature/moderation/admin-action.ts`
- 07 Still-unavailable copy names no cause — `src/lib/app/state/i18n/en.json`
- 07 Dead moderation spread — `src/lib/feature/comment/CommentActions.svelte`
- 07 uri slot guard untested — `src/lib/feature/comment/CommentActions.svelte`
- 07 AppliedRefreshFailed restore built from the current comment, not a pre-modal snapshot — `src/lib/feature/comment/CommentActions.svelte`
- 07 Contradictory toast when the re-read is live — `src/lib/feature/comment/CommentActions.svelte`
- 12 Null/empty handle or community name values stored — `src/lib/feature/modlog/names.ts`
- 12 Name maps typed `Record`, not `Partial<Record>` — `src/lib/feature/modlog/names.ts`
- 12 `ModlogNameClient` hand-written instead of `Pick<CovesClient>` — `src/lib/feature/modlog/names.ts`
- 12 Name maps are plain objects (prototype keys) — `src/lib/feature/modlog/names.ts`
- 12 No load-level test of a rejecting name lookup — `src/routes/modlog/page.test.ts`
- 12 `postLink` call sits outside the parse guard — `src/lib/feature/modlog/subject.ts`
- 12 Backend follow-up: `listActions` could hydrate actor handle and community name — backend `listActions`
- 13 `until` display assumes midnight — `src/lib/feature/modlog/filters.ts`
- 13 Invalid `since`/`until` are dropped silently — `src/lib/feature/modlog/filters.ts`
- 13 Date inputs have no from/to min/max — `src/routes/modlog/+page.svelte`
- 13 Chip rules duplicated — `src/routes/modlog/+page.svelte`
- 13 `action`/content type params untyped strings — `src/lib/feature/modlog/filters.ts`
- 13 Text filter values not trimmed — `src/lib/feature/modlog/filters.ts`
- 13 `routes.modlog.filters` is an unused duplicate of `modlog.filters.*` — `src/lib/app/state/i18n/en.json`
- 13 Chip accessible name and overflow — `src/routes/modlog/+page.svelte`
- 14 `hasActiveFilters` name list can drift from the allowlist — `src/lib/feature/modlog/filters.ts`
- 14 Pagination `<nav>` aria-label is the page title — `src/routes/modlog/+page.svelte`
- 14 Bad cursor stays in the URL after CursorReset — `src/routes/modlog/+page.ts`
- 14 Notices lack `role="status"` — `src/routes/modlog/+page.svelte`
- 14 CursorReset copy ("expired") — `src/lib/app/state/i18n/en.json`
- 14 Duplicated `modlogHref`/Clear filters snippet — `src/routes/modlog/+page.svelte`
- 14 Cursor reset not logged — `src/routes/modlog/+page.ts`
- 14 InvalidRequest with no filters shows the invalid-filters state — `src/routes/modlog/+page.ts`
- 14 No test that Next reappears after navigation settles — `src/routes/modlog/page.browser.test.ts`
- 15 SSR leak test strips `<script>` before asserting; public/admin overlap not forced — `tests/ssr/modlog.test.ts`
- 15 AdminAccessLost notice dropped under error states — `src/routes/modlog/+page.svelte`
- 15 AdminAccessLost copy used for AuthRequired — `src/lib/app/state/i18n/en.json`
- 15 `getViewerAuthority` and the listing run sequentially, not `Promise.all` — `src/routes/modlog/+page.ts`
- 15 `loadPublicActions` access parameter — `src/routes/modlog/+page.ts`
- 15 Action literals repeated in three places — `src/lib/api/coves/types.ts`, `src/lib/feature/modlog/filters.ts`
- 15 No admin-view pending-navigation test — `src/routes/modlog/page.browser.test.ts`
- 15 Mock returns 403 where the backend returns 401 — `tests/ssr/mock-upstream.ts`
- 16 Admin outer try also wraps name and snapshot resolution — `src/routes/modlog/+page.ts`
- 16 Three admin loader mutations survive the tests — `src/routes/modlog/page.test.ts`
- 16 No test of the private-subject marker condition — `src/lib/feature/modlog/ModlogEntry.browser.test.ts`
- 16 Private note whitespace and overflow — `src/lib/feature/modlog/ModlogEntry.svelte`
- 16 Private note label accessibility — `src/lib/feature/modlog/ModlogEntry.svelte`
- 16 No render test of admin `errorCode` states — `src/routes/modlog/page.browser.test.ts`
- 16 Admin ModerationUnavailable not logged — `src/routes/modlog/+page.ts`
- 16 No test of the actor fallback when `actorDid` is absent — `src/lib/feature/modlog/ModlogEntry.browser.test.ts`
- 17 `runLookupBatches` comment says lookups "never go out as one burst"; concurrent callers reach 16 — `src/lib/feature/modlog/names.ts`
- 17 PRD `rootUri` rule: absent when the indexed root is not a valid AT-URI and, in the public log, when the root has a Doxing/IllegalContent action or is no longer indexed (a Spam-removed root keeps it) — `docs/PRD_WEB_MODERATION_TOOLS.md`
- 17 PRD Admin log omits that a Doxing/IllegalContent removal deletes earlier removals' snapshots of the same subject — `docs/PRD_WEB_MODERATION_TOOLS.md`
- 17 PRD Product decision 3 "gone subjects" should read "subjects deleted by their author" — `docs/PRD_WEB_MODERATION_TOOLS.md`
- 17 Comment wording: "The public subject omits the comment's root" (only when withheld); root-URI log comment should cite admin `privateSubject` — `src/lib/feature/modlog/ModlogEntry.svelte`, `src/lib/feature/modlog/subject.ts`
- 17 A synchronously throwing lookup would reject `runLookupBatches`; fix `Promise.resolve().then(lookup)` — `src/lib/feature/modlog/names.ts`
- 17 Permissive `parseAtUri` lets a malformed `rootUri` become a same-origin dead link (hardening, scope addition) — `src/lib/feature/modlog/subject.ts`
- 17 No test of two restores reversing the same action (dedupe) — `src/lib/feature/modlog/snapshots.test.ts`
- 17 No batch-size assertion for snapshot or name lookups — `src/lib/feature/modlog/snapshots.test.ts`, `src/lib/feature/modlog/names.test.ts`
- 17 `privateSubject.uri === publicSubject.uri` guard untested — `src/lib/feature/modlog/ModlogEntry.browser.test.ts`
- 17 C17-E3 asserts `toContain('T')`; use a distinctive title — `src/lib/feature/modlog/ModlogEntry.browser.test.ts`
- 17 No load-level test that a rejecting snapshot lookup leaves the page result unchanged, or of an admin lookup failing with Forbidden — `src/routes/modlog/page.test.ts`
- 17 Snapshot key built by `refKey` and rebuilt by hand in the template — `src/lib/feature/modlog/snapshots.ts`, `src/routes/modlog/+page.svelte`
- 17 Snapshot body renders at full contrast; Goal says muted — `src/lib/feature/modlog/ModlogSnapshot.svelte`
- 17 No per-page lookup budget: ~50 off-page restores plus many communities can trip the visitor's 100/minute limit (scope addition) — `src/routes/modlog/+page.ts`, `src/lib/feature/modlog/snapshots.ts`

### Open product questions

- Q4 (answered 2026-11-14, user: treat it like the post page): the comment permalink page (`src/routes/c/[handle=handle]/post/[owner=actor]/[rkey]/comment/[commenter=actor]/[crkey]/+page.svelte`) renders `<Post actions>`, so admins get Remove/Restore there. Built: its loader returns an unavailable post (every kind, with a moderated post's community and `viewer.moderation`) instead of a 404 and skips the canonical redirect for it; the page's `displayUnavailable` (an `unavailablePosts` entry, else the server `unavailable`) shows `PostUnavailable` with Restore (when `viewer.moderation` includes `restore`) and hides the post, the single-thread banner and the focused thread. Restore uses `openPostRestore`; a live result reloads the focused thread (`focused-thread.ts` `focusedThread` checks it, shared with the loader) and brings back the post, banner and thread; a failed reload shows the post with the failed-thread message; results after navigation are dropped. A thread root that 404s after the post hydrated still 404s the route.

### Live checks before merge

- 17 (blocked: dev AppView on :8081 was down; needs new removals made after backend 7aad882): a comment entry links to its thread.
- 17: public and admin "Removed content" snapshot renders as plain text; the link URL is not clickable.
- 17: a restore entry shows its reversed removal's snapshot.
- 17: a Doxing removal shows no snapshot publicly but does in the admin view.
- 12: the "Subject hidden" state (not on dev data).
- 14: a real Next page in the public view (dev data had 2 entries).
- 15: a real Next page in the admin view.
- 16: retract-label entry wording ("Reverses an earlier NSFW label", not removal).
- 16: "Private note" on an admin entry.
- 16: a "Hidden from the public log" private subject.
