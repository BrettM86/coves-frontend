import { coves } from '$lib/api/client.svelte'
import type {
  AtUri,
  CommunityModerationActionToken,
  CommunityRef,
  ModerationActionToken,
} from '$lib/api/coves/types'
import { t } from '$lib/app/state/i18n'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import {
  type AdminActionRequest,
  type CommunityActionRequest,
  type CommunitySettledOutcome,
  openAdminAction,
  openAuthorityChoice,
  openCommunityAction,
  type RestoreSettledOutcome,
} from '$lib/feature/moderation/moderation.svelte'
import { rereadWhileCommunityRecordLags } from '$lib/feature/moderation/community-record-catch-up'
import { toast } from '$lib/ui/kit'
import {
  createPostRefresh,
  type PostRefreshResult,
  type UnavailablePostResult,
} from './post-refresh'

type OnRefreshed = (item: PostRefreshResult | UnavailablePostResult) => void

/**
 * The warning for an admin restore whose re-read is still unavailable. The
 * restore result reports `clear` even while the community removal stands, so
 * only the re-read says which removal is left.
 */
function adminStillUnavailableToast(item: PostRefreshResult | undefined): {
  type: 'warning'
  content: string
} {
  return {
    type: 'warning',
    content: t.get(
      item?.kind === 'unavailable' && item.reason === 'removed'
        ? 'moderation.authorityChoice.stillRemoved.byCommunity'
        : 'moderation.adminAction.restore.post.stillUnavailable',
    ),
  }
}

/**
 * The admin restore of a withheld post. The URI survives a withheld post; its
 * CID does not.
 */
function adminRestoreRequest(
  uri: AtUri,
  onRefreshed: OnRefreshed,
  community?: CommunityRef,
): AdminActionRequest<PostRefreshResult> {
  const onSettled = (
    outcome: RestoreSettledOutcome<PostRefreshResult>,
  ): void => {
    feeds.clear()
    switch (outcome.code) {
      case 'Applied':
      case 'Unchanged':
        onRefreshed(outcome.item)
        if (outcome.item.kind === 'unavailable') {
          toast(adminStillUnavailableToast(outcome.item))
          break
        }
        toast({
          type: 'success',
          content: t.get(
            `moderation.adminAction.restore.post.${outcome.code === 'Applied' ? 'applied' : 'unchanged'}`,
          ),
        })
        break
      case 'RestoredStillUnavailable':
        if (outcome.item) onRefreshed(outcome.item)
        toast(adminStillUnavailableToast(outcome.item))
        break
      case 'AppliedRefreshFailed':
        onRefreshed({
          kind: 'unavailable',
          reason: 'moderated',
          community,
          localState: 'RestoredAwaitingRefresh',
        })
        toast({
          type: 'warning',
          content: t.get('moderation.adminAction.restore.post.refreshFailed'),
        })
        break
      default: {
        const unhandled: never = outcome
        throw new Error('Unhandled restore outcome', { cause: unhandled })
      }
    }
  }
  return {
    mode: 'restore',
    subject: { kind: 'post', uri },
    // The instance restore deletes a hosted community's removal record in an
    // outbox attempted after commit (a failed attempt waits for the two-minute
    // sweep); re-read briefly in case the first attempt lands.
    refresh: rereadWhileCommunityRecordLags(
      createPostRefresh(coves()),
      (item) => item.kind === 'unavailable' && item.reason === 'removed',
    ),
    subjectOf: (item) =>
      item.kind === 'live'
        ? { kind: 'post', uri: item.post.uri, cid: item.post.cid }
        : { kind: 'post', uri },
    onRefreshed,
    onSettled,
  }
}

/**
 * The community restore of a withheld post. A community-removed post names
 * no community, so a failed re-read leaves a removed "reload to see it" row.
 */
function communityRestoreRequest(
  uri: AtUri,
  onRefreshed: OnRefreshed,
): CommunityActionRequest<PostRefreshResult> {
  const onSettled = (
    outcome: CommunitySettledOutcome<PostRefreshResult>,
  ): void => {
    feeds.clear()
    if (outcome.code === 'AppliedRefreshFailed') {
      onRefreshed({
        kind: 'unavailable',
        reason: 'removed',
        localState: 'RestoredAwaitingRefresh',
      })
      toast({
        type: 'warning',
        content: t.get('moderation.communityAction.restore.post.refreshFailed'),
      })
      return
    }
    onRefreshed(outcome.item)
    toast(communityRestoreToast(outcome))
  }
  return {
    authority: 'community',
    mode: 'restore',
    subject: { kind: 'post', uri },
    refresh: createPostRefresh(coves()),
    onRefreshed,
    onSettled,
  }
}

/** A withheld post's tombstone, as the restore needs it. */
export interface PostTombstone {
  community?: CommunityRef
  moderation?: ModerationActionToken[]
  communityModeration?: CommunityModerationActionToken[]
}

/** Which restore a tombstone offers: one authority, a choice of both, or none. */
export function tombstoneRestoreAuthority(
  tombstone: PostTombstone | undefined,
): 'admin' | 'community' | 'choice' | undefined {
  const admin = tombstone?.moderation?.includes('restore') ?? false
  const community = tombstone?.communityModeration?.includes('restore') ?? false
  if (admin && community) return 'choice'
  if (admin) return 'admin'
  if (community) return 'community'
  return undefined
}

/** Opens the restore a tombstone offers; nothing when it offers none. */
export function openTombstoneRestore(
  uri: AtUri,
  onRefreshed: OnRefreshed,
  tombstone: PostTombstone | undefined,
): void {
  const community = tombstone?.community
  switch (tombstoneRestoreAuthority(tombstone)) {
    case 'choice':
      openAuthorityChoice<PostRefreshResult>({
        authority: 'choice',
        ...(community ? { community: community.did } : {}),
        admin: adminRestoreRequest(uri, onRefreshed, community),
        communityAction: communityRestoreRequest(uri, onRefreshed),
      })
      return
    case 'admin':
      openAdminAction(adminRestoreRequest(uri, onRefreshed, community))
      return
    case 'community':
      openCommunityAction(communityRestoreRequest(uri, onRefreshed))
      return
    case undefined:
      return
  }
}

/**
 * The toast for a settled community restore whose re-read landed. A re-read
 * that is still unavailable warns instead, naming the admin removal only when
 * the re-read shows one.
 */
export function communityRestoreToast(
  outcome: Exclude<
    CommunitySettledOutcome<PostRefreshResult>,
    { code: 'AppliedRefreshFailed' }
  >,
): { type: 'success' | 'warning'; content: string } {
  if (outcome.item.kind === 'unavailable') {
    return {
      type: 'warning',
      content: t.get(
        outcome.item.reason === 'moderated'
          ? 'moderation.authorityChoice.stillRemoved.byAdmin'
          : 'moderation.communityAction.restore.post.stillUnavailable',
      ),
    }
  }
  return {
    type: 'success',
    content: t.get(
      `moderation.communityAction.restore.post.${outcome.code === 'Applied' ? 'applied' : 'alreadyApplied'}`,
    ),
  }
}
