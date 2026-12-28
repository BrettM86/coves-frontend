<script lang="ts" module>
  import type { DID } from '$lib/types/atproto'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import Markdown from '$lib/feature/markdown/Markdown.svelte'
  import { settings } from '$lib/app/state/settings.svelte'
  import LabelStat from '$lib/ui/info/LabelStat.svelte'
  import EndPlaceholder from '$lib/ui/layout/EndPlaceholder.svelte'
  import SidebarButton from '$lib/ui/sidebar/SidebarButton.svelte'
  import {
    action,
    Button,
    Expandable,
    Menu,
    MenuButton,
    modal,
    Spinner,
    toast,
  } from '$lib/ui/kit'
  import { Ellipsis, Flame, Icon, Settings } from '$lib/ui/kit/icon'
  /**
   * Purge a community by DID.
   * Not yet available in the Coves API.
   */
  export async function purgeCommunity(_did: DID): Promise<void> {
    toast({
      content: 'Purging communities is not yet available',
      type: 'warning',
    })
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { autoHideScrollbar } from '$lib/ui/kit/util/auto-hide-scrollbar'
  import { coves } from '$lib/api/client.svelte'
  import { loadThreadSidebar } from './thread-sidebar'
  import type {
    CommunityRef,
    CommunityView as CovesCommunityView,
    CommunityViewDetailed,
  } from '$lib/api/coves/types'
  import EntityHeader from '$lib/feature/shell/EntityHeader.svelte'
  import CommunityBlockMenuItem from './CommunityBlockMenuItem.svelte'
  import SubscribeButton from './SubscribeButton.svelte'
  import CommunityOriginLink from './CommunityOriginLink.svelte'
  import CommunityModerators from './CommunityModerators.svelte'
  import type { CommunityModeratorRow } from './moderators'
  import CommunitySoftwareLogo from './CommunitySoftwareLogo.svelte'
  import {
    communityDisplayName,
    communityMention,
    communityIdentifier,
    canOpenModTools,
  } from './helpers'

  type HydratedCommunity = CovesCommunityView | CommunityViewDetailed
  type CommunityType = CommunityRef | HydratedCommunity

  /**
   * Narrows a community to a hydrated view. A bare `CommunityRef` (e.g. the
   * post's embedded community) carries no counts or viewer state, so features
   * that depend on them must be gated behind this guard.
   */
  function isHydratedCommunity(c: CommunityType): c is HydratedCommunity {
    return 'subscriberCount' in c
  }

  /**
   * A signed-in reader can toggle a block only once the server says which way
   * it stands. A guest is offered Block, which opens the sign-in prompt, on
   * any hydrated community: a bare ref offers a signed-in reader no menu, so
   * a guest who signed in from it would lose the menu.
   */
  function showBlock(c: CommunityType): boolean {
    if (!profile.isAuthenticated) return isHydratedCommunity(c)
    return isHydratedCommunity(c) && c.viewer?.blocked !== undefined
  }

  interface Props {
    community: CommunityType | Promise<CommunityType>
    hydrate?: boolean
    showHeader?: boolean
    class?: string
    moderators?: CommunityModeratorRow[]
  }

  let {
    community,
    hydrate = false,
    showHeader = true,
    class: clazz = '',
    moderators,
  }: Props = $props()

  // Only visible thread sidebars need details. Keep the embedded identity
  // while loading and discard results from a previous navigation or session.
  const threadDid = $derived(
    hydrate && !(community instanceof Promise) ? community.did : undefined,
  )
  let details = $state<Awaited<ReturnType<typeof loadThreadSidebar>>>()
  $effect(() => {
    details = undefined
    if (!threadDid) return
    // Sorting comments replaces the embedded ref without changing the community.
    const ref = untrack(() => community)
    if (ref instanceof Promise) return
    void profile.sessionGeneration
    const api = coves()
    const desktop = window.matchMedia('(min-width: 64rem)')
    let active = true
    const load = () => {
      if (!desktop.matches) return
      desktop.removeEventListener('change', load)
      void loadThreadSidebar(api, ref).then((result) => {
        if (active) details = result
      })
    }
    desktop.addEventListener('change', load)
    load()
    return () => {
      active = false
      desktop.removeEventListener('change', load)
    }
  })

  function hasDescription(c: CommunityType): c is CommunityViewDetailed {
    return 'description' in c && c.description !== undefined
  }

  function hasBanner(c: CommunityType): c is CommunityViewDetailed {
    return 'banner' in c && c.banner !== undefined
  }
</script>

{#await details?.community ?? community}
  <div
    class="w-full h-full grid place-items-center"
    role="status"
    aria-label={$t('aria.loading')}
  >
    <Spinner width={24} />
  </div>
{:then community}
  <aside
    {@attach autoHideScrollbar}
    class={['min-w-full pt-0 text-muted flex flex-col gap-1', clazz]}
  >
    {#if showHeader}
      <EntityHeader
        name={communityDisplayName(community)}
        avatar={community.avatar}
        banner={hasBanner(community) ? community.banner : undefined}
        avatarCircle={false}
      >
        {#snippet nameDetail()}
          <span class="flex max-w-full items-center gap-1">
            <span class="min-w-0 truncate">{communityMention(community)}</span>
            <CommunitySoftwareLogo software={community.originSoftware} />
          </span>
        {/snippet}
      </EntityHeader>
    {/if}

    {#if isHydratedCommunity(community) || profile.isAdmin}
      <EndPlaceholder size="xs" margin="sm">
        {$t('form.post.community')}
      </EndPlaceholder>
    {/if}
    {#if isHydratedCommunity(community)}
      <SubscribeButton {community} variant="card" />
    {/if}
    {#if isHydratedCommunity(community) && canOpenModTools(community.viewer)}
      <!-- A link out of the card, never the current page, so it skips
           SidebarButton's selected state. -->
      <Button
        color="tertiary"
        alignment="left"
        rounding="xl"
        weight="none"
        shadow="none"
        class="text-slate-600 hover:text-slate-900 dark:text-zinc-400 hover:dark:text-zinc-50"
        href="/c/{communityIdentifier(community)}/settings"
      >
        {#snippet prefix()}
          <Icon src={Settings} size="18" />
        {/snippet}
        {$t('routes.community.settings.modTools')}
      </Button>
    {/if}
    {#if showBlock(community) || profile.isAdmin}
      <Menu placement="bottom-start">
        {#snippet target(attachment)}
          <SidebarButton
            {@attach attachment}
            label={$t('post.actions.more.label')}
            icon={Ellipsis}
          />
        {/snippet}
        {#if showBlock(community)}
          <CommunityBlockMenuItem {community} />
        {/if}
        {#if profile.isAdmin}
          <MenuButton
            color="danger-subtle"
            onclick={() =>
              modal({
                title: $t('admin.purgeCommunity.title'),
                body: `${communityDisplayName(community)}: ${$t('admin.purgeCommunity.warning')}`,
                actions: [
                  action({
                    close: true,
                    content: $t('common.cancel'),
                  }),
                  action({
                    action: () => purgeCommunity(community.did),
                    close: true,
                    content: $t('admin.purge'),
                    type: 'danger',
                    icon: Flame,
                  }),
                ],
                dismissable: true,
                type: 'error',
              })}
            icon={Flame}
          >
            {$t('admin.purge')}
          </MenuButton>
        {/if}
      </Menu>
    {/if}
    {#if isHydratedCommunity(community) && community.originUrl}
      <CommunityOriginLink
        origin={community.origin}
        originUrl={community.originUrl}
        software={community.originSoftware}
      />
    {/if}
    <!--
      Stats are only present on a hydrated community view. The post permalink
      sidebar passes the post's embedded `CommunityRef`, which carries no counts
      — gate the whole block so the card degrades to its header instead of
      throwing on `undefined.toString()`.
    -->
    {#if isHydratedCommunity(community)}
      {@const hydrated = community}
      <EndPlaceholder size="xs" margin="sm">
        {$t('cards.site.stats')}
      </EndPlaceholder>

      <div class="grid grid-cols-2 gap-3 px-3">
        <LabelStat
          label={$t('cards.community.members')}
          content={hydrated.subscriberCount.toString()}
          formatted
        />
        <LabelStat
          label={$t('content.posts')}
          content={hydrated.postCount.toString()}
          formatted
        />
      </div>
      <!-- Always mounted: a bridged community shows its notice with no rows. -->
      <CommunityModerators
        community={hydrated}
        moderators={details?.moderators ?? moderators}
      />
    {/if}

    {#if hasDescription(community) && community.description}
      <EndPlaceholder size="xs" margin="sm">
        {$t('common.info')}
      </EndPlaceholder>
      <div class="space-y-3 px-1.5 text-sm">
        <Expandable bind:open={settings.expand.about}>
          {#snippet title()}
            <span class="px-2 py-1 w-full">
              {$t('cards.site.about')}
            </span>
          {/snippet}
          <Markdown source={community.description} />
        </Expandable>
      </div>
    {/if}
  </aside>
{/await}
