<script lang="ts">
  import { page } from '$app/state'
  import { loginUrl, signupUrl } from '$lib/app/util/login-url'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { LINKED_INSTANCE_URL } from '$lib/app/state/instance.svelte'
  import { theme } from '$lib/app/state/theme/theme.svelte'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import { Button, Option, Select } from '$lib/ui/kit'
  import {
    Icon,
    Bookmark,
    ChevronsUpDown,
    CircleHelp,
    UserRound,
    House,
    LogIn,
    Info,
    Monitor,
    Moon,
    Settings,
    Sun,
    SwatchBook,
    UserPlus,
  } from '$lib/ui/kit/icon'
  import type { ClassValue } from 'svelte/elements'
  import { autoHideScrollbar } from '$lib/ui/kit/util/auto-hide-scrollbar'
  import EndPlaceholder from '$lib/ui/layout/EndPlaceholder.svelte'
  import SidebarButton from '$lib/ui/sidebar/SidebarButton.svelte'
  import SidebarCommunities from './SidebarCommunities.svelte'

  const helpHref = '/c/coves'

  interface Props {
    style?: string
    class?: ClassValue
  }

  let { style = '', class: clazz = '' }: Props = $props()
</script>

<nav
  aria-label={$t('aria.sidebar.title')}
  class={['flex flex-col overflow-auto gap-1', clazz]}
  {@attach autoHideScrollbar}
  {style}
>
  <SidebarButton href="/" label={$t('nav.home')} icon={House} exact />
  {#if profile.current.type === 'authenticated'}
    <Button
      href={`/profile/${encodeURIComponent(profile.current.handle)}`}
      color="tertiary"
      alignment="left"
      size="md"
      rounding="xl"
      class="flex flex-row gap-2! items-center"
    >
      {#snippet prefix()}
        <Avatar
          url={profile.current.avatar}
          did={profile.current.did}
          alt={profile.current.handle}
          width={24}
        />
      {/snippet}
      <div class="flex-1 min-w-0 truncate">
        <div class="font-medium truncate">
          {profile.current.handle ?? $t('account.guest')}
        </div>
        {#if !LINKED_INSTANCE_URL}
          <div class="secondary-label text-meta">
            {profile.current.instance}
          </div>
        {/if}
      </div>
    </Button>
  {/if}
  <EndPlaceholder margin="sm" size="xs">{$t('profile.profile')}</EndPlaceholder>
  {#if profile.current.type === 'authenticated'}
    <SidebarButton
      icon={UserRound}
      href={`/profile/${encodeURIComponent(profile.current.handle)}`}
      label={$t('profile.profile')}
    />
    <SidebarButton href="/saved" label="Saved" icon={Bookmark} />
  {:else}
    <SidebarButton
      href={loginUrl(page.url)}
      label={$t('account.login')}
      icon={LogIn}
    />
    <SidebarButton
      href={signupUrl(page.url)}
      label={$t('account.signup')}
      icon={UserPlus}
      data-sveltekit-reload
    />
  {/if}
  <EndPlaceholder margin="sm" size="xs">{$t('nav.menu.app')}</EndPlaceholder>
  <SidebarButton
    href="/settings"
    label={$t('nav.menu.settings')}
    icon={Settings}
  />
  <Select bind:value={theme.colorScheme} size="sm">
    {#snippet target(attachment)}
      <SidebarButton
        {@attach attachment}
        label={$t('nav.menu.colorscheme.label')}
        icon={theme.colorScheme == 'system'
          ? Monitor
          : theme.colorScheme == 'light'
            ? Sun
            : Moon}
        class="w-full relative"
      >
        <Option value="system" class="hidden" icon={Monitor}>
          {$t('nav.menu.colorscheme.system')}
        </Option>
        <Option value="light" class="hidden" icon={Sun}>
          {$t('nav.menu.colorscheme.light')}
        </Option>
        <Option value="dark" class="hidden" icon={Moon}>
          {$t('nav.menu.colorscheme.dark')}
        </Option>
        <Icon size="16" src={ChevronsUpDown} class="ml-auto" />
      </SidebarButton>
    {/snippet}
  </Select>
  <SidebarButton href="/theme" label={$t('nav.menu.theme')} icon={SwatchBook} />
  <SidebarButton
    href={helpHref}
    label={$t('nav.menu.helpAndFeedback')}
    icon={CircleHelp}
    exact
  />
  <SidebarButton href="/legal" label="Legal &amp; source" icon={Info} />
  <SidebarCommunities {helpHref} />

  <div class="flex-1 h-full mt-auto"></div>
</nav>
