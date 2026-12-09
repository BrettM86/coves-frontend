<script lang="ts">
  import type { CommunityViewDetailed } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import EntityHeader from '$lib/feature/shell/EntityHeader.svelte'
  import { action, Button, Menu, MenuButton, modal, toast } from '$lib/ui/kit'
  import { formatRelativeDate } from '$lib/ui/util/RelativeDate.svelte'
  import { Icon, Ellipsis, Flame, Settings } from '$lib/ui/kit/icon'
  import { purgeCommunity } from './CommunityCard.svelte'
  import CommunityBlockMenuItem from './CommunityBlockMenuItem.svelte'
  import SubscribeButton from './SubscribeButton.svelte'
  import CommunityOriginLink from './CommunityOriginLink.svelte'
  import CommunityModerators from './CommunityModerators.svelte'
  import CommunityRoleBadge from './CommunityRoleBadge.svelte'
  import type { CommunityModeratorRow } from './moderators'
  import CommunitySoftwareLogo from './CommunitySoftwareLogo.svelte'
  import {
    communityDisplayName,
    communityMention,
    communityIdentifier,
    canOpenModTools,
  } from './helpers'

  interface Props {
    community: CommunityViewDetailed
    banner?: boolean
    class?: string
    compact?: 'always' | 'lg'
    avatarCircle?: boolean
    moderators?: CommunityModeratorRow[]
  }

  let {
    community,
    banner = true,
    class: clazz = '',
    compact,
    moderators,
    ...rest
  }: Props = $props()

  // A signed-in reader can toggle a block only once the server says which way
  // it stands. A guest is always offered Block, which opens the sign-in prompt.
  let showBlock = $derived(
    !profile.isAuthenticated || community.viewer?.blocked !== undefined,
  )
</script>

<EntityHeader
  {...rest}
  {compact}
  banner={banner ? community.banner : undefined}
  avatar={community.avatar}
  name={communityDisplayName(community)}
  url="/c/{communityIdentifier(community)}"
  stats={[
    {
      name: $t('cards.community.members'),
      value: community.subscriberCount.toString(),
    },
    {
      name: $t('content.posts'),
      value: community.postCount.toString(),
    },
    {
      name: $t('stats.created'),
      format: false,
      value: formatRelativeDate(
        new Date(community.createdAt),
        {
          style: 'short',
        },
        $locale,
      ).toString(),
    },
  ]}
  bio={community.description}
  class={['tracking-normal', clazz]}
>
  {#snippet nameDetail()}
    <span class="flex min-w-0 items-center gap-2">
      <button
        onclick={() => {
          navigator?.clipboard?.writeText?.(communityMention(community))
          toast({ content: $t('toast.copied') })
        }}
        class="text-sm flex gap-1 items-center min-w-0 max-w-full"
      >
        <span class="min-w-0 truncate">{communityMention(community)}</span>
        <CommunitySoftwareLogo software={community.originSoftware} />
      </button>
      <CommunityRoleBadge role={community.viewer?.role} />
    </span>
  {/snippet}
  <div
    class={[
      'flex items-center gap-2 h-max w-max',
      compact == 'lg' && 'lg:hidden',
    ]}
  >
    <SubscribeButton {community} variant="header" />

    {#if canOpenModTools(community.viewer)}
      <Button
        color="secondary"
        size="square-lg"
        href="/c/{communityIdentifier(community)}/settings"
        aria-label={$t('routes.community.settings.modTools')}
        title={$t('routes.community.settings.modTools')}
      >
        <Icon src={Settings} size="16" />
      </Button>
    {/if}
    {#if showBlock || profile.isAdmin}
      <Menu placement="top-end">
        {#snippet target(attachment)}
          <Button
            {@attach attachment}
            size="square-lg"
            icon={Ellipsis}
            aria-label={$t('post.actions.more.label')}
          />
        {/snippet}
        {#if showBlock}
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
  </div>
  {#if community.originUrl}
    <!-- The sidebar card carries this link from lg up, where the Shell shows
         the suffix column; below that the banner carries it. -->
    <!-- A wrapper, because the button's own scoped display rule outranks a
         lg:hidden class passed to it. -->
    <div class="lg:hidden">
      <CommunityOriginLink
        origin={community.origin}
        originUrl={community.originUrl}
        software={community.originSoftware}
        class="w-max"
      />
    </div>
  {/if}
  <!-- The sidebar card carries the roster from lg up, as with the origin link. -->
  <div class="lg:hidden">
    <CommunityModerators {community} {moderators} />
  </div>
</EntityHeader>
