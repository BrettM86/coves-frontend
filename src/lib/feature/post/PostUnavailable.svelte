<script lang="ts" module>
  import type { PostUnavailableKind } from './owner'

  /**
   * The i18n key of the card and page title for each unavailable kind. A
   * restore awaiting its re-read no longer reads as removed.
   */
  export function unavailableTitleKey(
    kind: PostUnavailableKind,
    localState?: 'RestoredAwaitingRefresh',
  ): string {
    if (localState === 'RestoredAwaitingRefresh')
      return 'post.unavailable.unavailableTitle'
    return kind === 'moderated' || kind === 'removed'
      ? 'post.unavailable.removedTitle'
      : 'post.unavailable.unavailableTitle'
  }
</script>

<script lang="ts">
  import type {
    CommunityModerationActionToken,
    CommunityRef,
    ModerationActionToken,
  } from '$lib/api/coves/types'
  import { t } from '$lib/app/state/i18n'
  import { communityDisplayName } from '$lib/feature/community/helpers'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { Material } from '$lib/ui/kit'
  import { Ban } from '$lib/ui/kit/icon'
  import PostRestoreMenu from './PostRestoreMenu.svelte'
  import { tombstoneRestoreAuthority } from './post-restore'

  interface Props {
    kind: PostUnavailableKind
    /** The post's community, when the backend names it (moderated posts). */
    community?: CommunityRef
    moderation?: ModerationActionToken[]
    communityModeration?: CommunityModerationActionToken[]
    onRestore?: () => void
    localState?: 'RestoredAwaitingRefresh'
  }

  let {
    kind,
    community,
    moderation,
    communityModeration,
    onRestore,
    localState,
  }: Props = $props()
  let canRestore = $derived(
    !!onRestore &&
      (kind === 'moderated' || kind === 'removed') &&
      tombstoneRestoreAuthority({ moderation, communityModeration }) !==
        undefined,
  )
  let titleKey = $derived(unavailableTitleKey(kind, localState))
  let descriptionKey = $derived(
    localState === 'RestoredAwaitingRefresh'
      ? 'moderation.adminAction.restore.reloadToSee'
      : `post.unavailable.${kind}`,
  )
</script>

<!-- A tombstone: never the author, whose identity the withheld post hides. -->
<Material padding="lg" rounding="2xl" class="py-12">
  {#if canRestore && onRestore}
    <div class="flex justify-end">
      <PostRestoreMenu {onRestore} />
    </div>
  {/if}
  <Placeholder icon={Ban} title={$t(titleKey)} description={$t(descriptionKey)}>
    {#if community}
      <p class="text-sm text-center">
        {$t('post.unavailable.community', {
          default: communityDisplayName(community),
        })}
      </p>
    {/if}
  </Placeholder>
</Material>
