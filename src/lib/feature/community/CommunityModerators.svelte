<script lang="ts">
  import type { CommunityView } from '$lib/api/coves/types'
  import { t } from '$lib/app/state/i18n'
  import { userLink } from '$lib/app/util/links'
  import { parseWebUrl } from '$lib/app/util/url'
  import { userLabel } from '$lib/feature/user/helpers'
  import EndPlaceholder from '$lib/ui/layout/EndPlaceholder.svelte'
  import {
    communityRoleLabelKey,
    type CommunityModeratorRow,
  } from './moderators'

  interface Props {
    community: CommunityView
    moderators?: CommunityModeratorRow[]
    class?: string
  }

  let { community, moderators, class: clazz = '' }: Props = $props()

  /** A bridged community's home host: the origin, else the URL's hostname. */
  const bridgedHost = $derived(
    community.originUrl
      ? community.origin || parseWebUrl(community.originUrl)?.hostname
      : undefined,
  )

  function roleLabel(role: string): string {
    const key = communityRoleLabelKey(role)
    return key ? $t(key) : role
  }
</script>

<!--
  @component
  A hosted community's owner and moderators, each linked to their profile.
  A bridged community is moderated on its home instance, so it gets a
  "Moderated on <host>" notice instead. Renders nothing with no rows.
-->
{#if community.originUrl}
  {#if bridgedHost}
    <div data-testid="community-moderators" class={clazz}>
      <p
        data-testid="community-moderated-on"
        class="px-3 text-sm text-slate-600 dark:text-zinc-400"
      >
        {$t('cards.community.moderatedOn', { host: bridgedHost })}
      </p>
    </div>
  {/if}
{:else if moderators && moderators.length > 0}
  <section data-testid="community-moderators" class={clazz}>
    <EndPlaceholder size="xs" margin="sm">
      {$t('cards.community.moderators')}
    </EndPlaceholder>
    <ul class="flex flex-col gap-1 px-3 text-sm">
      {#each moderators as moderator (moderator.did)}
        <li class="flex min-w-0 items-center justify-between gap-2">
          <a
            href={userLink(moderator)}
            class="min-w-0 truncate font-medium text-slate-900 hover:underline dark:text-zinc-100"
          >
            {userLabel(moderator)}
          </a>
          <span class="shrink-0 text-xs text-slate-500 dark:text-zinc-500">
            {roleLabel(moderator.role)}
          </span>
        </li>
      {/each}
    </ul>
  </section>
{/if}
