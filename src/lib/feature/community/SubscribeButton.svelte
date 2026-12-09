<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import { profile } from '$lib/app/state/auth.svelte'
  import { errorMessage } from '$lib/app/util/error'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { t } from '$lib/app/state/i18n'
  import { requireSignIn } from '$lib/feature/auth/sign-in-prompt.svelte'
  import { Button, toast } from '$lib/ui/kit'
  import { Check, Plus } from '$lib/ui/kit/icon'
  import {
    forgetFavorite,
    isFavoritePending,
    subscribedCommunities,
    type ListedCommunity,
  } from './subscribed-communities.svelte'
  import {
    isSubscribed,
    isSubscriptionPending,
    toggleSubscription,
  } from './subscription.svelte'

  interface Props {
    community: ListedCommunity
    /**
     * Where the button sits; picks size and shape.
     * - `header`: community page header (large)
     * - `card`: sidebar/info card (medium, left-aligned)
     * - `row`: list row; collapses to an icon in `compact` view on narrow containers
     * - `tile`: explore-page tile
     */
    variant: 'header' | 'card' | 'row' | 'tile'
    /** Row layout only. */
    view?: 'cozy' | 'compact'
  }

  let { community, variant, view = 'compact' }: Props = $props()

  // A guest is offered Subscribe, which opens the sign-in prompt. State left
  // from an earlier session does not apply to them. An expired session keeps
  // its last-known state.
  let guest = $derived(!profile.isAuthenticated && !profile.sessionExpired)
  let subscribed = $derived(!guest && isSubscribed(community))
  // A favorite change is a subscribe call too; letting an unsubscribe race it
  // could leave the viewer subscribed.
  let pending = $derived(
    !guest &&
      (isSubscriptionPending(community) || isFavoritePending(community)),
  )
  let label = $derived(
    subscribed
      ? $t('cards.community.subscribed')
      : $t('cards.community.subscribe'),
  )

  async function onPress(): Promise<void> {
    if (!requireSignIn()) return
    // The viewer the sidebar list belongs to when pressed; a late response
    // must not land in the next viewer's list.
    const owner = subscribedCommunities.owner
    const outcome = await toggleSubscription(community, coves())
    if (outcome.kind === 'error') {
      if (isExpiredSessionError(outcome.error) && profile.sessionExpired) return
      toast({ content: errorMessage(outcome.error), type: 'error' })
    } else if (outcome.kind === 'ok') {
      // The sidebar list reads the index, which lags the firehose.
      if (outcome.subscribed) {
        subscribedCommunities.remember(community, owner)
      } else if (subscribedCommunities.owner === owner) {
        forgetFavorite(community)
      }
      toast({
        content: outcome.subscribed
          ? $t('toast.subscribedCommunity')
          : $t('toast.unsubscribedCommunity'),
        type: 'success',
      })
    }
  }
</script>

{#if variant === 'header'}
  <Button
    disabled={pending}
    loading={pending}
    color={subscribed ? 'secondary' : 'primary'}
    onclick={onPress}
    class="relative z-[inherit]"
    size="lg"
    icon={subscribed ? Check : Plus}
  >
    {label}
  </Button>
{:else if variant === 'card'}
  <Button
    disabled={pending}
    loading={pending}
    size="md"
    color={subscribed ? 'secondary' : 'primary'}
    onclick={onPress}
    class="px-4 relative z-[inherit]"
    alignment="left"
    icon={subscribed ? Check : Plus}
  >
    {label}
  </Button>
{:else if variant === 'row'}
  <Button
    disabled={pending}
    onclick={onPress}
    size="custom"
    title={label}
    color={subscribed ? 'secondary' : 'primary'}
    rounding="xl"
    class={[
      subscribed && 'text-slate-600 dark:text-zinc-400',
      ' h-8.5 rounded-full',
      view == 'compact'
        ? 'aspect-square @md:px-2 @md:min-w-30 @md:aspect-auto'
        : 'px-3',
    ]}
    icon={subscribed ? Check : Plus}
  >
    <span class={[view == 'compact' && 'hidden', '@md:block']}>
      {label}
    </span>
  </Button>
{:else}
  <Button
    disabled={pending}
    onclick={onPress}
    title={label}
    color={subscribed ? 'secondary' : 'primary'}
    class={[subscribed && 'text-slate-600 dark:text-zinc-400']}
    icon={subscribed ? Check : Plus}
  >
    <span class={['@md:block']}>
      {label}
    </span>
  </Button>
{/if}
