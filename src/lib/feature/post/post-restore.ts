import { coves } from '$lib/api/client.svelte'
import type { AtUri, CommunityRef } from '$lib/api/coves/types'
import { t } from '$lib/app/state/i18n'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import {
  openAdminAction,
  type RestoreSettledOutcome,
} from '$lib/feature/moderation/moderation.svelte'
import { toast } from '$lib/ui/kit'
import {
  createPostRefresh,
  type PostRefreshResult,
  type UnavailablePostResult,
} from './post-refresh'

/** The URI survives a withheld post; its CID does not. */
export function openPostRestore(
  uri: AtUri,
  onRefreshed: (item: PostRefreshResult | UnavailablePostResult) => void,
  community?: CommunityRef,
): void {
  const onSettled = (
    outcome: RestoreSettledOutcome<PostRefreshResult>,
  ): void => {
    feeds.clear()
    switch (outcome.code) {
      case 'Applied':
      case 'Unchanged':
        onRefreshed(outcome.item)
        toast({
          type: 'success',
          content: t.get(
            `moderation.adminAction.restore.post.${outcome.code === 'Applied' ? 'applied' : 'unchanged'}`,
          ),
        })
        break
      case 'RestoredStillUnavailable':
        if (outcome.item) onRefreshed(outcome.item)
        toast({
          type: 'warning',
          content: t.get(
            'moderation.adminAction.restore.post.stillUnavailable',
          ),
        })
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
  openAdminAction<PostRefreshResult>({
    mode: 'restore',
    subject: { kind: 'post', uri },
    refresh: createPostRefresh(coves()),
    subjectOf: (item) =>
      item.kind === 'live'
        ? { kind: 'post', uri: item.post.uri, cid: item.post.cid }
        : { kind: 'post', uri },
    onRefreshed,
    onSettled,
  })
}
