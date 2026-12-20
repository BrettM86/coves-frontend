<script lang="ts">
  import ToastContent from './ToastContent.svelte'
  import { errorMessage } from '$lib/app/util/error'
  import { FONT_CLASSES, fontClass } from '$lib/app/util/font'
  import { markHydrated } from '$lib/app/util/ssr'
  import { deployReloadTarget } from '$lib/app/util/deploy-reload'
  import { browser } from '$app/environment'
  import { afterNavigate, beforeNavigate } from '$app/navigation'
  import { navigating, page, updated } from '$app/state'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import { settings } from '$lib/app/state/settings.svelte'
  import { getDefaultColors } from '$lib/app/state/theme/presets'
  import {
    inDarkColorScheme,
    rgbToHex,
    theme,
  } from '$lib/app/state/theme/theme.svelte'
  import CovesSidebar from '$lib/feature/instance/CovesSidebar.svelte'
  import ModerationModals from '$lib/feature/moderation/ModerationModals.svelte'
  import SignInPrompt from '$lib/feature/auth/SignInPrompt.svelte'
  import BlueskyImportOffer from '$lib/feature/bluesky-import/BlueskyImportOffer.svelte'
  import FirstSignIn from '$lib/feature/first-sign-in/FirstSignIn.svelte'
  import { notificationListReturn } from '$lib/feature/notification/return.svelte'
  import { unreadNotifications } from '$lib/feature/notification/unread.svelte'
  import { unavailablePosts } from '$lib/feature/post/unavailable-posts.svelte'

  import ExpandableImage from '$lib/ui/generic/ExpandableImage.svelte'
  import { Shell } from '$lib/ui/layout'
  import GlobalSearch from '$lib/feature/shell/navbar/GlobalSearch.svelte'
  import Navbar from '$lib/feature/shell/navbar/Navbar.svelte'
  import Sidebar from '$lib/feature/shell/Sidebar.svelte'
  import SessionRecovery from '$lib/feature/shell/SessionRecovery.svelte'
  import VerifyEmailBanner from '$lib/feature/email-verification/VerifyEmailBanner.svelte'
  import { Button, ModalContainer, toast, ToastContainer } from '$lib/ui/kit'
  import nProgress from 'nprogress'
  import 'nprogress/nprogress.css'
  import { onMount, untrack } from 'svelte'
  import { Forward } from '$lib/ui/kit/icon'
  import '../app.css'

  interface Props {
    children?: import('svelte').Snippet
  }

  let { children }: Props = $props()

  afterNavigate(() => unavailablePosts.clear())

  nProgress.configure({
    minimum: 0.4,
    trickleSpeed: 200,
    easing: 'ease-out',
    speed: 300,
    showSpinner: false,
  })

  onMount(() => {
    markHydrated()
    if (browser) {
      if (window.location.hash == 'main') {
        history.replaceState(
          null,
          '',
          window.location.toString().replace('#main', ''),
        )
      }
      document.body.querySelector('.loader')?.classList.add('hidden')
    }
  })

  // The unread count lives for the whole tab, so the layout starts it once
  // and never stops it; the store follows sign-in and sign-out on its own.
  onMount(() => {
    unreadNotifications.start()
    notificationListReturn.start()
  })

  // Tells a return from a followed notification's thread from other entries.
  beforeNavigate(notificationListReturn.noteNavigation)

  // After a deploy, the next link click loads the new build in full.
  beforeNavigate((navigation) => {
    const target = deployReloadTarget(updated.current, navigation)
    if (!target) return
    navigation.cancel()
    location.href = target
  })

  afterNavigate((navigation) => {
    notificationListReturn.noteArrival(navigation)
    if (navigation.to)
      unreadNotifications.noteNavigation(navigation.to.url.pathname)
  })

  if (browser) {
    // The server already stamped the default font's class (hooks.server.ts),
    // so this only changes anything for a visitor who picked another font.
    $effect(() => {
      const root = document.documentElement.classList
      const wanted = fontClass(settings.font)
      for (const c of FONT_CLASSES) if (c !== wanted) root.remove(c)
      root.add(wanted)
    })

    $effect(() => {
      // Replacing the inline style must keep an open lightbox's scroll lock.
      const html = document.documentElement
      const { overflow, scrollbarGutter } = html.style
      html.setAttribute('style', theme.vars)
      html.style.overflow = overflow
      html.style.scrollbarGutter = scrollbarGutter
    })

    $effect(() => {
      document.documentElement.dir =
        ($locale == 'he' || $locale == 'ar') && settings.useRtl ? 'rtl' : 'ltr'
    })
  }

  // Sync server-validated session into client-side profile state.
  // hooks.server.ts validates the coves_session cookie and returns the user
  // via +layout.server.ts; this effect hydrates the client profile from it.
  $effect(() => {
    const { session, sessionGeneration, sessionExpired } = page.data
    untrack(() =>
      profile.syncFromServer(session ?? undefined, {
        sessionGeneration,
        sessionExpired,
      }),
    )
  })

  // A failed session check can make the user appear logged out while their
  // cookie is preserved. Warn once for each ongoing failure kind, and reset
  // after recovery so a later outage can notify again.
  let notifiedAuthError: App.AuthErrorKind | null = null
  $effect(() => {
    const authError = page.data.authError
    if (authError === 'network_error' || authError === 'rate_limited') {
      if (notifiedAuthError !== authError) {
        notifiedAuthError = authError
        toast({
          content: $t(
            authError === 'rate_limited'
              ? 'toast.sessionRateLimited'
              : 'toast.serverUnreachable',
          ),
          type: 'warning',
        })
      }
    } else {
      notifiedAuthError = null
    }
  })

  let nprogressTimeout = -1
  $effect(() => {
    if (navigating.to) {
      clearTimeout(nprogressTimeout)
      nprogressTimeout = setTimeout(
        () => nProgress.start(),
        200,
      ) as unknown as number
    } else {
      if (nprogressTimeout > -1) {
        clearTimeout(nprogressTimeout)
        nprogressTimeout = -1
        nProgress.done()
      }
    }
  })
</script>

<svelte:head>
  <meta
    name="theme-color"
    content={rgbToHex(
      theme.colorScheme && inDarkColorScheme()
        ? (theme.current.colors.zinc?.[925] ?? getDefaultColors().zinc[925])
        : (theme.current.colors.slate?.[25] ?? getDefaultColors().slate[25]),
    )}
  />
  <meta
    name="description"
    content="Coves — community forums on the atmosphere"
  />
  <meta property="og:image" content={`${page.url.origin}/share.png`} />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta
    property="og:image:alt"
    content="The Coves crab waving above the waves"
  />
  <meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<Button
  class="fixed -top-16 focus:top-0 left-0 m-4 z-300 transition-all"
  href="#main"
  icon={Forward}
>
  Skip Navigation
</Button>

<Shell>
  <ToastContainer
    class={page.route.id === '/login' ? 'max-md:pb-24' : undefined}
  >
    {#snippet content(toast)}
      <ToastContent {toast} />
    {/snippet}
  </ToastContainer>
  <ExpandableImage />
  <ModalContainer closeLabel={$t('common.back')} formatError={errorMessage} />
  <ModerationModals />
  <FirstSignIn />
  <SignInPrompt />
  <BlueskyImportOffer />

  {#snippet sidebar({ style: s, class: c })}
    <Sidebar class={[c, 'p-3 sm:p-6 w-full']} style={s} />
  {/snippet}
  {#snippet main({ style: s, class: c })}
    <main
      class="px-3 pt-3 sm:px-6 sm:pt-6 min-w-0 w-full flex flex-col h-full relative {c}"
      style={s}
      id="main"
    >
      {#if page.route.id === '/explore/communities' || page.route.id === '/search'}
        <div class="z-1 mb-3 md:hidden"><GlobalSearch /></div>
      {/if}
      <SessionRecovery />
      <VerifyEmailBanner />
      {@render children?.()}
    </main>
  {/snippet}
  {#snippet navbar({ style: s, class: c })}
    <Navbar class={c} style={s} />
  {/snippet}
  {#snippet suffix({ class: c })}
    {#if page.data.slots?.sidebar?.component}
      {@const SvelteComponent = page.data.slots.sidebar.component}
      <SvelteComponent
        {...page.data.slots.sidebar.props}
        class={[c, 'p-3 sm:p-6']}
      />
    {:else}
      <CovesSidebar class={[c, 'p-3 sm:p-6']} />
    {/if}
  {/snippet}
</Shell>
