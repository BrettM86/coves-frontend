<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import type {
    AtUri,
    CID,
    CommunityRef,
    CommunityViewDetailed,
    ModerationView,
  } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { LOCAL_INSTANCE_DOMAIN } from '$lib/app/state/instance/domain'
  import { log } from '$lib/app/util/log'
  import { communityDisplayName } from '$lib/feature/community/helpers'
  import {
    labelAttribution,
    type LabelOrigin,
  } from '$lib/feature/post/content-labels'
  import type { DID } from '$lib/types/atproto'
  import AppealDialog from './AppealDialog.svelte'
  import {
    communityHosting,
    communityLabelSourceDid,
  } from './community-label-source'

  interface Props {
    content: {
      uri: AtUri
      cid: CID
      author?: { did: DID }
      record?: { labels?: unknown } | null
      moderation?: ModerationView
      community?: CommunityRef
    }
  }

  let { content }: Props = $props()

  let origins = $derived(labelAttribution(content))
  let shownOrigin = $state<LabelOrigin>()
  let open = $state(false)
  // Fixed when the dialog opens: an expiring session signs the viewer out
  // mid-appeal, and the form must stay to say so.
  let appealSubject = $state<{ uri: AtUri; cid: CID }>()

  // The community behind a community mark; undefined while it is read, or
  // when it cannot be established.
  let markCommunity = $state<CommunityRef | CommunityViewDetailed>()
  // The latest community read, reused when the dialog reopens on the same
  // community. A failed read is dropped so the next open retries.
  let communityRead:
    { did: DID; read: Promise<CommunityViewDetailed | undefined> } | undefined
  let hosting = $derived(
    communityHosting(markCommunity?.origin, LOCAL_INSTANCE_DOMAIN),
  )

  // Only the author can appeal, and only a label Coves moderation or a
  // community not hosted elsewhere applied.
  function canAppeal(origin: LabelOrigin): boolean {
    return (
      (origin === 'instance' ||
        (origin === 'community' && hosting !== 'remote')) &&
      profile.current.type === 'authenticated' &&
      profile.current.did === content.author?.did
    )
  }

  function fixAppealSubject(origin: LabelOrigin): void {
    appealSubject = canAppeal(origin)
      ? { uri: content.uri, cid: content.cid }
      : undefined
  }

  function readCommunity(did: DID): Promise<CommunityViewDetailed | undefined> {
    if (communityRead?.did === did) return communityRead.read
    const read = coves()
      .getCommunity({ community: did })
      .catch((error: unknown) => {
        log.warn(
          '[LabelAttribution] Community read failed',
          error instanceof XrpcError
            ? `${error.status} ${error.errorName}`
            : error instanceof Error
              ? error.name
              : 'UnknownError',
        )
        if (communityRead?.read === read) communityRead = undefined
        return undefined
      })
    communityRead = { did, read }
    return read
  }

  async function resolveCommunity(): Promise<void> {
    const did = communityLabelSourceDid(content)
    if (!did || content.community?.did === did) {
      markCommunity = did ? content.community : undefined
      fixAppealSubject('community')
      return
    }
    markCommunity = undefined
    appealSubject = undefined
    const resolved = await readCommunity(did)
    // The viewer may have switched lines, or the content its community.
    if (shownOrigin !== 'community' || communityLabelSourceDid(content) !== did)
      return
    markCommunity = resolved
    fixAppealSubject('community')
  }

  function learnMore(origin: LabelOrigin): void {
    shownOrigin = origin
    if (origin === 'community') void resolveCommunity()
    else fixAppealSubject(origin)
    open = true
  }
</script>

{#if origins.length > 0}
  <div class="flex flex-col gap-1 text-sm text-slate-600 dark:text-zinc-400">
    {#each origins as origin (origin)}
      <p class="flex flex-wrap items-center gap-x-2">
        <span>{$t(`moderation.labelAttribution.${origin}`)}</span>
        <button
          type="button"
          class="font-medium text-slate-900 underline hover:no-underline dark:text-zinc-100"
          onclick={() => learnMore(origin)}
        >
          {$t('moderation.labelAttribution.learnMore')}
        </button>
      </p>
    {/each}
  </div>
{/if}

<!-- Mounted only while open: a feed renders many of these. -->
{#if open && shownOrigin}
  <AppealDialog
    bind:open
    origin={shownOrigin}
    subject={appealSubject}
    communityName={shownOrigin === 'community' && markCommunity
      ? communityDisplayName(markCommunity)
      : undefined}
    communityHomeInstance={shownOrigin === 'community' && hosting === 'remote'
      ? markCommunity?.origin?.trim()
      : undefined}
  />
{/if}
