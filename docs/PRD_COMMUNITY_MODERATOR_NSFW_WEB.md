# Community moderator NSFW marks — web

The PRD lives in the backend repo: coves `docs/PRD_COMMUNITY_MODERATOR_NSFW.md` (coves main 31920090). This file records how the web client implements it.

## Implementation notes

### Chunks

- 01 Report queue: appeal entries with Grant and Deny (deploy gate) — 37064cb7
- 02 Post and comment menus: Mark NSFW and remove the community mark — c487f335
- 03 "Learn more" community copy and the community appeal — 85a09e58
- 04 Notification rows for community marks and appeal outcomes — 85885bb3
- 05 Public modlog: community label entries and filters — 7e663325

### Decisions (Bretton, 2026-12-07)

- Notification rows for community marks and appeal outcomes name no moderator (the modlog names them). If the backend sends a moderator, the web may show it as the previous build does, but the default wording names only the community.
- Grant on a queue appeal opens the community retract confirmation dialog (the one "Remove NSFW label" uses). Deny is an inline button like Dismiss: no dialog, inline error, and Retry after a temporary failure resends the same idempotency key. `denyAppeal` takes no message.
- An appeal entry names the subject view's author as the appellant, falling back to the DID when the view is absent or names someone else. It shows the appellant's reason quoted and "Appeal" as its badge in place of report reasons and count.
- A queue entry whose `entryType` is neither `report` nor `appeal`, or an `appeal` entry with no `appeal` object, is not rendered. A missing `entryType` reads as `report`.
- "Remove NSFW label" is the retraction wording for both community and Coves marks; dialog titles and toasts say "community" or "Coves".
- All appeals of a community mark go to the hosting server. A remote community shows the home-instance line as the fallback; otherwise Appeal is offered.
- Community-only "Mark NSFW" is one tap with no confirm step. Admins who also moderate keep the act-as choice.
- The moderators' "N open reports" reads "N items to review".

### Notes on the landed code

- Deploy gate: chunk 01 must be deployed before the AppView at coves main 31920090. Chunks 03 and 04 should ship before that AppView too: without 04, a community `contentLabeled` row reads "Coves moderation labeled your post NSFW." and its Appeal sends an instance appeal that answers `NoActiveLabel`.
- Community procedures go through `createCommunitySubmission` in `src/lib/feature/moderation/community-action.ts` (getCommunityState → expectedVersion, fresh idempotency key, classified failures, Retry resends the same input). `CommunityAuthorityForm` has `retract-label` and `label` modes. The submission has an optional `procedureError` hook and outcomes `ContentChanged`, `ContentChangedRefreshFailed` and `SubjectRemoved`.
- Client methods for the `social.coves.community.*` procedures are named apart from the instance methods of the same short names: `retractCommunityContentLabel`, `labelCommunityContent`, `denyCommunityAppeal` and `appealCommunityContentLabel`.
- Backend contract: retract takes no `cid`; label takes `cid` and `labelValue: 'nsfw'`; output `{uri, version, actionId?, alreadyApplied}`. Errors: `UnsupportedLabel` 400, `ContentChanged` 409, `SubjectRemoved` 409, `RateLimitExceeded` 429 (labels have their own budget, so the removal-limit copy does not apply), `PostNotFound`/`CommentNotFound`. `denyAppeal`: `AppealNotFound`, `AppealAlreadyResolved`, `Forbidden`, `ModerationUnavailable`. `appealContentLabel` adds `NotAppealable` to the instance appeal errors.
- Settled community outcomes are `Applied`, `AlreadyApplied` and `AppliedRefreshFailed`; every caller treats all three as committed. After `Temporary` the identical input and key are resent; after `StateReadFailed` state is read before anything is sent; after `StateConflict` the next confirmation uses the re-read version and a fresh key.
- `labelContent` sends the strongRef the moderator viewed, never `state.currentSubject`; after `ContentChanged` the re-read item's strongRef replaces it.
- `AppealDialog` takes optional `communityName`/`communityHomeInstance`; origin `community` sends the community appeal.
- `ModerationModals` lazy-loads dialogs, so "no dialog opened" tests assert `modals.communityAction.open`, not a synchronous `[role="dialog"]` count.
- Serving the web locally needs `PUBLIC_INSTANCE_DOMAIN=coves.social`, else c-science counts as a remote community. End-to-end helpers live in `tests/oauth/community-nsfw-fixtures.ts`; seed mari is an instance admin and a c-science moderator, so end-to-end community actions choose Community on the act-as choice.

### Deferred, still open

- Retract a mark from a removed post's tombstone (`PostUnavailable.svelte`); today the path is restore then retract.
- Concealment of a granted community appeal row while an instance label survives (granted-row blur).
- Notify the author when a community NSFW mark is retracted (backlog issue 2026-12-05-notify-author-on-community-nsfw-mark-retraction).
- Cross-server appeal forwarding for remote communities (PRD § 12 follow-up).
- A visible pending indicator on the one-tap community mark.
- The public modlog subtitle still reads "Removals and restores by this server's admins" though the log now lists community NSFW labels.

### Not observed live

- "N items to review" counting appeals, and the community-only one-tap mark without a dialog: no non-admin roster moderator exists locally.
- The instance `contentLabeled` notification row: the backend emits none for instance marks.
