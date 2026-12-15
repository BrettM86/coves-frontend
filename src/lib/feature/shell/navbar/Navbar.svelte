<script lang="ts">
  import { page } from '$app/state'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { Menu, Spinner } from '$lib/ui/kit'
  import {
    Icon,
    Compass,
    House,
    Menu as MenuIcon,
    SquarePen,
  } from '$lib/ui/kit/icon'
  import type { ClassValue } from 'svelte/elements'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import GlobalSearch from './GlobalSearch.svelte'
  import CommandsWrapper from './commands/CommandsHost.svelte'
  import NavButton from '$lib/ui/navbar/NavButton.svelte'
  import NotificationBell from '$lib/feature/notification/NotificationBell.svelte'
  import { unreadNotifications } from '$lib/feature/notification/unread.svelte'

  interface Props {
    style?: string
    class?: ClassValue
  }

  let { style = '', class: clazz = '' }: Props = $props()
</script>

<CommandsWrapper />
<nav class={['navbar @container', clazz]} {style} data-sveltekit-preload-data>
  <NavButton
    href="/"
    label={$t('nav.home')}
    icon={House}
    class="order-0 md:hidden!"
  />
  <a
    href="/"
    title={$t('nav.home')}
    aria-current={page.url.pathname === '/' ? 'page' : undefined}
    class="wordmark hidden md:block ml-4 mr-auto text-2xl"
  >
    Coves
  </a>
  <div
    class="hidden md:block min-w-0 flex-1 max-w-md mx-3 xl:absolute xl:left-1/2 xl:-translate-x-1/2 xl:w-full xl:mx-0"
  >
    <GlobalSearch />
  </div>
  <NavButton
    href="/explore/communities"
    label={$t('routes.explore.title')}
    icon={Compass}
    isSelectedFilter={(path) => path.startsWith('/explore')}
    class="order-1 md:before:hidden md:font-normal md:not-hover:bg-transparent md:not-hover:text-muted"
  />
  <NavButton
    label={$t('nav.create.label')}
    href="/create"
    isSelectedFilter={(path) => path.startsWith('/create')}
    icon={SquarePen}
    class="order-2 nav-btn-primary"
  />
  <NotificationBell
    count={unreadNotifications.count}
    class="order-3 md:-mr-1"
  />
  <Menu placement="bottom">
    {#snippet target(attachment)}
      <button
        {@attach attachment}
        class={[
          'w-10 h-10 rounded-full',
          'text-muted hover:bg-recessed transition-colors relative grid place-items-center',
          ' group cursor-pointer order-4',
        ]}
        title={$t('profile.profile')}
      >
        {#if profile.current?.jwt}
          <div
            class={[
              'h-full aspect-square object-cover rounded-full grid place-items-center',
              'bg-recessed',
            ]}
          >
            <Avatar
              url={profile.current.avatar}
              did={profile.current.did}
              width={36}
              alt={profile.current.handle}
              class="motion-safe:group-hover:scale-95 motion-safe:transition-transform"
            />
          </div>
        {:else}
          <div class="w-full h-full grid place-items-center">
            <Icon src={MenuIcon} size="18" />
          </div>
        {/if}
      </button>
    {/snippet}
    {#snippet children(open)}
      {#if open}
        {#await import('./Profile.svelte')}
          <div class="p-8 w-full h-full grid place-items-center">
            <Spinner width={20} label={$t('aria.loading')} />
          </div>
        {:then { default: Profile }}
          <Profile />
        {/await}
      {/if}
    {/snippet}
  </Menu>
</nav>

<style>
  @reference '../../../../app.css';

  .navbar {
    width: 100%;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-evenly;
    padding: calc(var(--spacing) * 2);
    box-sizing: border-box;

    @variant max-md {
      padding-left: calc(var(--spacing) * 8);
      padding-right: calc(var(--spacing) * 8);

      & > :global(*) {
        flex: 1;
      }
    }

    @variant md {
      gap: calc(var(--spacing) * 1);
    }
  }
</style>
