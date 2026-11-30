<script lang="ts">
  import type {
    CommunityView,
    CommunityViewDetailed,
  } from '$lib/api/coves/types'
  import { t } from '$lib/app/state/i18n'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import Blobs from '$lib/ui/generic/Blobs.svelte'
  import { Button, modal } from '$lib/ui/kit'
  import type { Snippet } from 'svelte'
  import { Icon, Info } from '$lib/ui/kit/icon'
  import CommunityCard from './CommunityCard.svelte'
  import SubscribeButton from './SubscribeButton.svelte'
  import {
    communityDisplayName,
    communityAddress,
    communityIdentifier,
  } from './helpers'
  import { isImageSourceUrl, withPreset } from '$lib/api/coves/image-proxy'

  interface Props {
    community: CommunityView
    children?: Snippet
  }

  let { community, children }: Props = $props()

  function getBanner(c: CommunityView): string | undefined {
    const url = (c as CommunityViewDetailed).banner
    return url && isImageSourceUrl(url) ? url : undefined
  }

  let banner = $derived(getBanner(community))
  let bannerError = $state(false)
</script>

{#snippet communityInfo()}
  <CommunityCard {community} />
{/snippet}

<div
  class={[
    'flex flex-col items-start gap-2 p-4 h-full cursor-pointer',
    'rounded-[inherit] overflow-hidden hover:bg-slate-50 hover:dark:bg-zinc-925 relative z-0 transition-colors',
  ]}
>
  <a
    href="/c/{communityIdentifier(community)}"
    aria-label={$t('aria.postDecor.openLink')}
    title="{communityDisplayName(community)} ({communityAddress(community)})"
    class="absolute inset-0 z-10"
  ></a>
  <div
    class="-m-4 mask-b-from-25% relative h-24"
    style="min-width: calc(100% + calc(var(--spacing) * 8));"
  >
    {#if banner && !bannerError}
      <img
        src={withPreset(banner, 'banner')}
        onerror={() => (bannerError = true)}
        alt=""
        class="object-cover min-h-full min-w-full"
      />
    {:else}
      <div class="scale-200 min-w-full mask-b-from-25%">
        <Blobs seed={community.name} />
      </div>
    {/if}
  </div>
  <div class="flex flex-row gap-3 justify-between w-full items-start">
    <header class="flex-1 min-w-0 flex flex-col group">
      <h3 class="font-medium truncate leading-6 text-xl font-display">
        {communityDisplayName(community)}
      </h3>
      <p class="text-sm truncate text-slate-600 dark:text-zinc-400">
        {communityAddress(community)}
      </p>
    </header>
    <Avatar
      url={community.avatar}
      alt={communityDisplayName(community)}
      width={48}
      circle={null}
      class="rounded-xl bg-slate-100 dark:bg-zinc-800 ring-1 ring-slate-200 dark:ring-zinc-700"
    />
  </div>
  {#if community.visibility === 'private'}
    <span
      class="text-xs px-1.5 py-0.5 rounded bg-slate-200 dark:bg-zinc-700 text-slate-600 dark:text-zinc-400"
    >
      {$t('routes.admin.config.listingType.local')}
    </span>
  {/if}
  <div class="flex gap-2 items-center justify-end w-full z-30 mt-auto">
    <Button
      rounding="xl"
      color="ghost"
      onclick={() =>
        modal({ title: $t('form.post.community'), snippet: communityInfo })}
      aria-label={$t('common.info')}
      size="square-md"
    >
      <Icon src={Info} size="16" />
    </Button>
    <SubscribeButton {community} variant="tile" />
  </div>
  {#if children}
    <div class="flex flex-row gap-2 items-center">
      {@render children?.()}
    </div>
  {/if}
</div>
