<script lang="ts">
  import type { AtUri, PostView } from '$lib/api/coves/types'
  import { t } from '$lib/app/state/i18n'
  import { settings } from '$lib/app/state/settings.svelte'
  import SaveButton from '$lib/feature/saves/SaveButton.svelte'
  import FormattedNumber from '$lib/ui/util/FormattedNumber.svelte'
  import { Button, Menu, Spinner, toast } from '$lib/ui/kit'
  import { Icon, Bug, Ellipsis, MessageSquare, Share } from '$lib/ui/kit/icon'
  import {
    EMPTY_POST_STATS,
    EMPTY_POST_VIEWER,
    VoteButton,
  } from '$lib/feature/vote'
  import { postLink } from '../helpers'

  interface Props {
    post: PostView
    debug?: boolean
    style?: string
    onPostRefreshed: (targetUri: string, refreshed: PostView) => void
    onPostRestored?: (targetUri: AtUri, restored: PostView) => void
  }

  let {
    post = $bindable(),
    debug = $bindable(false),
    style = '',
    onPostRefreshed,
    onPostRestored,
  }: Props = $props()
  const buttonSquare = 'w-9 h-9'
  // The bar reverses below sm; reverseActions flips either direction.
  let direction = $derived(
    settings.posts.reverseActions
      ? 'flex-row-reverse max-sm:flex-row'
      : 'flex-row max-sm:flex-row-reverse',
  )

  function share(): void {
    const link = new URL(postLink(post), location.origin).toString()

    if (navigator.share)
      navigator.share?.({
        url: link,
      })
    else {
      navigator.clipboard.writeText(link)
      toast({ content: $t('toast.copied') })
    }
  }
</script>

{#snippet debugButton()}
  {#if settings.debugInfo}
    {#if debug}
      {#await import('$lib/ui/util/debug/DebugObject.svelte') then { default: DebugObject }}
        <DebugObject object={post} bind:open={debug} />
      {/await}
    {/if}
    <Button
      onclick={() => (debug = true)}
      title="Debug"
      size="custom"
      color="tertiary"
      rounding="lg"
      class="{buttonSquare} text-inherit!"
      icon={Bug}
    ></Button>
  {/if}
{/snippet}

{#snippet shareButton()}
  <Button
    rounding="lg"
    color="tertiary"
    size="custom"
    class="{buttonSquare} text-inherit!"
    onclick={() => share()}
    title={$t('post.actions.more.share')}
  >
    <Icon src={Share} size="18" />
  </Button>
{/snippet}

{#snippet moreMenu()}
  <Menu placement="bottom-end">
    {#snippet target(popover)}
      <Button
        {@attach popover}
        title={$t('post.actions.more.label')}
        color="tertiary"
        rounding="lg"
        size="custom"
        class="{buttonSquare} text-inherit!"
      >
        <Icon src={Ellipsis} size="18" />
      </Button>
    {/snippet}
    {#snippet children(open)}
      {#if open}
        {#await import('./PostActionsMenu.svelte')}
          <div class="p-8 w-full h-full grid place-items-center">
            <Spinner width={20} label={$t('aria.loading')} />
          </div>
        {:then { default: PostActionsMenu }}
          <PostActionsMenu {post} {onPostRefreshed} {onPostRestored} />
        {/await}
      {/if}
    {/snippet}
  </Menu>
{/snippet}

<!--
  @component
  A post's action bar: votes and comments on the left,
  menu, share and save on the right. Phones mirror the groups.
-->
<footer
  class={[
    'post-actions flex items-center shrink-0 h-9 gap-2 text-muted',
    direction,
  ]}
  {style}
>
  <VoteButton
    uri={post.uri}
    cid={post.cid}
    bind:stats={post.stats}
    bind:viewer={post.viewer}
    emptyStats={EMPTY_POST_STATS}
    emptyViewer={EMPTY_POST_VIEWER}
    variant="post"
  />
  <Button
    size="custom"
    href="{postLink(post)}#comments"
    color="tertiary"
    class="text-inherit! h-full px-2 gap-1"
    rounding="lg"
    target={settings.openLinksInNewTab ? '_blank' : ''}
  >
    <!-- Named by its text rather than aria-label, so the name includes the
         visible count. -->
    <span class="sr-only">{$t('post.actions.comments')}</span>
    <Icon src={MessageSquare} size="18" />
    <FormattedNumber
      number={post.stats?.commentCount ?? 0}
      class="content-metadata"
    />
  </Button>
  <div class="flex-1"></div>
  {@render debugButton()}
  <div class="flex shrink-0 items-center">
    {@render moreMenu()}
    {@render shareButton()}
    <SaveButton subject={post.uri} viewer={post.viewer} {post} />
  </div>
</footer>

<style>
  /* 36px targets with the bubble fill on hover. */
  .post-actions :global(:is(a, button):not([aria-pressed])) {
    min-width: 36px;
    min-height: 36px;
  }

  .post-actions :global(:is(a, button):not([aria-pressed]):hover) {
    background-color: var(--color-inset-surface);
  }
</style>
