<script lang="ts">
  import { page } from '$app/state'
  import { saveRead } from '$lib/api/coves/save-read'
  import type {
    AtUri,
    CommentView,
    PostView,
    SavedItem,
  } from '$lib/api/coves/types'
  import { loginUrl } from '$lib/app/util/login-url'
  import { requireSignIn } from '$lib/feature/auth/sign-in-prompt.svelte'
  import { LEGACY_POST_COLLECTION } from '$lib/feature/post/helpers'
  import { Button, MenuButton, toast } from '$lib/ui/kit'
  import { Bookmark, Icon, RefreshCw } from '$lib/ui/kit/icon'
  import { renderedSaveSession, saves, type SaveViewer } from './saves.svelte'

  // A reactive prop default would reassign cached viewer data on account switch.
  const mountedSession = renderedSaveSession() ?? null
  let {
    subject,
    viewer,
    post,
    comment,
    viewerSession = mountedSession,
    menu = false,
  }: {
    subject: AtUri
    viewer?: SaveViewer
    post?: PostView
    comment?: CommentView
    viewerSession?: string | null
    menu?: boolean
  } = $props()

  $effect.pre(() => saves.observe(subject, viewer))
  const bookmarkState = $derived(
    saves.state(
      subject,
      !viewer?.[saveRead] && viewerSession === saves.session
        ? viewer
        : undefined,
    ),
  )
  const checking = $derived(
    bookmarkState.checking ||
      (bookmarkState.saved &&
        !bookmarkState.saveVersion &&
        !bookmarkState.busy),
  )
  const label = $derived(
    saves.needsLogin
      ? 'Sign in again to save'
      : checking
        ? 'Checking save…'
        : bookmarkState.saved
          ? 'Unsave'
          : 'Save',
  )

  let pulse = $state(false)

  async function act() {
    if (!requireSignIn()) return
    if (saves.needsLogin) {
      location.assign(loginUrl(page.url))
      return
    }
    const session = saves.session
    pulse =
      !menu &&
      !checking &&
      !bookmarkState.saved &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let view: SavedItem['view'] | undefined
    if (
      post &&
      !bookmarkState.saved &&
      (viewer?.[saveRead]?.session ?? viewerSession) === session
    ) {
      view = comment
        ? {
            $type: 'social.coves.actor.getSaved#savedComment',
            comment,
            root: post,
          }
        : { $type: 'social.coves.actor.getSaved#savedPost', post }
    }
    await saves.toggle(subject, bookmarkState, view)
    if (!bookmarkState.saved || checking || session !== saves.session)
      pulse = false
    if (session === saves.session && saves.needsLogin) {
      toast({
        content: 'Sign in again with the same account to access private saves.',
        action: () => {
          if (session === saves.session && saves.needsLogin)
            location.assign(loginUrl(page.url))
        },
      })
    }
  }
</script>

{#snippet bookmark()}
  <Icon
    src={checking ? RefreshCw : Bookmark}
    size="18"
    class={bookmarkState.saved
      ? 'text-brand dark:text-community'
      : 'text-muted'}
    fill={bookmarkState.saved && !checking ? 'currentColor' : 'none'}
  />
{/snippet}

{#if menu}
  <MenuButton onclick={act} disabled={bookmarkState.busy} prefix={bookmark}>
    {label}
  </MenuButton>
{:else if bookmarkState.saved || checking || !subject.includes(`/${LEGACY_POST_COLLECTION}/`)}
  <Button
    onclick={act}
    aria-label={label}
    title={label}
    aria-pressed={bookmarkState.saved}
    disabled={bookmarkState.busy}
    color="tertiary"
    size="custom"
    rounding="lg"
    class="size-9 shrink-0"
  >
    <span class="relative inline-flex" aria-hidden="true">
      {#if pulse && bookmarkState.saved}
        <svg
          class="burst absolute inset-0 overflow-visible text-brand dark:text-community pointer-events-none"
          width="18"
          height="18"
          viewBox="-9 -9 18 18"
          fill="currentColor"
        >
          <circle class="ring-wave" fill="none" stroke="currentColor" />
          {#each Array(7) as _, i}
            <g transform="rotate({(i * 360) / 7 - 17})">
              <circle
                class="spark"
                style:--reach={i % 2 ? '15.68px' : '17.68px'}
              />
            </g>
          {/each}
        </svg>
      {/if}
      <span
        class="inline-flex origin-top"
        class:rebound={pulse && bookmarkState.saved}
        onanimationend={() => (pulse = false)}
      >
        {@render bookmark()}
      </span>
    </span>
  </Button>
{/if}

<style>
  @media (prefers-reduced-motion: no-preference) {
    .rebound {
      animation: rebound 460ms ease-in;
    }
    .burst {
      animation: fade 350ms 110ms ease-in both;
    }
    .ring-wave {
      animation: expand 350ms 110ms ease-out;
    }
    .spark {
      animation: scatter 350ms 110ms ease-out;
    }
  }

  @keyframes rebound {
    24% {
      transform: scale(1.105, 0.58);
      animation-timing-function: cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
  }
  @keyframes fade {
    from {
      opacity: 1;
    }
    to {
      opacity: 0;
    }
  }
  @keyframes expand {
    from {
      r: 4.14px;
      stroke-width: 4px;
    }
    to {
      r: 13.68px;
      stroke-width: 0;
    }
  }
  @keyframes scatter {
    from {
      transform: translateX(4.14px);
      r: 0;
    }
    50% {
      r: 1.35px;
    }
    to {
      transform: translateX(var(--reach));
      r: 0;
    }
  }
</style>
