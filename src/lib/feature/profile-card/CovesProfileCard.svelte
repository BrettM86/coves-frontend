<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  import covesMascotUrl from '$lib/assets/lil_dude.svg'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import Blobs from '$lib/ui/generic/Blobs.svelte'
  import { Icon, Pencil, Plus } from '$lib/ui/kit/icon'
  import { t } from '$lib/app/state/i18n'
  import { profileCardArea, type ProfileCardField } from './areas'
  import { collapseBlankLines } from './bio-preview'

  interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'class'> {
    /** The label strip's text, after the Coves mascot. */
    label: string
    /** Shown at the end of the label strip, such as "Drop here". */
    labelAside?: string
    handle?: string
    did?: string
    banner?: string
    avatar?: string
    displayName?: string
    bio?: string
    /**
     * What a field without a value shows: grey placeholder bars, or what the
     * Coves profile header shows by default (generated banner and avatar,
     * the handle in place of a name, no bio).
     */
    emptyFields: 'placeholder' | 'default'
    /** The account's current avatar, shown when `emptyFields` is 'default'. */
    accountAvatar?: string
    /** The slot being filled, which the card outlines. */
    active?: ProfileCardField
    /** CSS animation for the fields that have a value. */
    animation?: string
    /**
     * Makes every slot a button that calls this with its field, and marks
     * empty slots with a plus. Without it the card is a read-only preview.
     */
    onpick?: (field: ProfileCardField) => void
    /** Says "No bio yet" where a read-only card has no bio. */
    showEmptyBio?: boolean
    class?: string
  }

  let {
    label,
    labelAside,
    handle,
    did,
    banner,
    avatar,
    displayName,
    bio,
    emptyFields,
    accountAvatar,
    active,
    animation,
    onpick,
    showEmptyBio = false,
    class: className = '',
    ...rest
  }: Props = $props()

  let placeholders = $derived(emptyFields === 'placeholder')

  function slot(field: ProfileCardField): (string | false)[] {
    return [
      profileCardArea[field],
      'transition-shadow',
      active === field &&
        (field === 'avatar'
          ? 'ring-2 ring-slate-900 dark:ring-zinc-100'
          : 'ring-2 ring-inset ring-slate-900 dark:ring-zinc-100'),
      !!onpick && 'group cursor-pointer text-left focus-visible:outline-2',
      !!onpick &&
        (field === 'avatar'
          ? 'focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400'
          : 'focus-visible:-outline-offset-2 focus-visible:outline-blue-600 dark:focus-visible:outline-blue-400'),
      !!onpick &&
        field !== 'avatar' &&
        'hover:bg-slate-100 dark:hover:bg-zinc-900',
    ]
  }

  /** What makes a slot a button when the card is pickable; nothing otherwise. */
  function pickable(
    field: ProfileCardField,
    label?: string,
  ): Record<string, unknown> {
    if (!onpick) return {}
    const pick = onpick
    return {
      type: 'button',
      'aria-label': label,
      'aria-pressed': active === field,
      'data-pick': field,
      onclick: () => pick(field),
    }
  }
</script>

<div class={['profile-card', className]} {...rest}>
  <span
    class="flex min-w-0 items-center gap-1.5 px-3 text-[13px] leading-5 font-semibold [grid-area:label]"
  >
    <!-- The sidebar's Coves mascot, as a background: it is decoration. -->
    <span
      class="size-[18px] shrink-0 bg-contain bg-center bg-no-repeat"
      style:background-image={`url(${covesMascotUrl})`}
      aria-hidden="true"
    ></span>
    <span class="truncate">{label}</span>
    {#if labelAside}
      <span
        class="ml-auto shrink-0 font-medium text-slate-500 dark:text-zinc-400"
      >
        {labelAside}
      </span>
    {/if}
  </span>

  <svelte:element
    this={onpick ? 'button' : 'div'}
    class={[slot('banner'), 'relative overflow-hidden']}
    data-active={active === 'banner' ? '' : undefined}
    {...pickable(
      'banner',
      $t(banner ? 'profileCard.changeBanner' : 'profileCard.addBanner'),
    )}
  >
    {#if banner}
      <img src={banner} alt="" class="size-full object-cover" style:animation />
    {:else if placeholders}
      <span class="block size-full bg-slate-200 dark:bg-zinc-800"></span>
    {:else}
      <span class="block size-full scale-150">
        <Blobs seed={handle ?? did ?? 'coves'} />
      </span>
    {/if}
    {#if onpick}
      {@render hoverShade('')}
      {@render imageBadge(!!banner, 'right-2 bottom-2')}
    {/if}
  </svelte:element>

  <svelte:element
    this={onpick ? 'button' : 'span'}
    class={[
      slot('avatar'),
      'relative border-3 border-slate-50 dark:border-zinc-950',
      !placeholders && 'shadow-md',
    ]}
    data-active={active === 'avatar' ? '' : undefined}
    {...pickable(
      'avatar',
      $t(
        avatar || accountAvatar
          ? 'profileCard.changeAvatar'
          : 'profileCard.addAvatar',
      ),
    )}
  >
    {#if avatar}
      <img
        src={avatar}
        alt=""
        class="block size-[50px] rounded-full object-cover md:size-[74px]"
        style:animation
      />
    {:else if placeholders}
      <span
        class="block size-[50px] rounded-full bg-slate-300 md:size-[74px] dark:bg-zinc-700"
      ></span>
    {:else}
      <Avatar
        width={74}
        url={accountAvatar}
        {did}
        alt={handle ?? ''}
        circle
        class="size-[50px]! md:size-[74px]!"
      />
    {/if}
    {#if onpick}
      {@render hoverShade('rounded-full')}
      {@render imageBadge(!!(avatar || accountAvatar), 'right-0 bottom-0')}
    {/if}
  </svelte:element>

  <svelte:element
    this={onpick ? 'button' : 'span'}
    class={[
      slot('displayName'),
      'min-w-0 truncate leading-7 tracking-tight',
      // The handle standing in for a missing name is long; a smaller size
      // keeps it readable on a phone instead of cutting it off.
      !displayName && !onpick && !placeholders && handle
        ? 'text-base font-semibold'
        : 'text-xl font-bold',
    ]}
    data-active={active === 'displayName' ? '' : undefined}
    style:animation={displayName ? animation : undefined}
    {...pickable('displayName')}
  >
    {#if displayName}
      {#if onpick}
        <span class="sr-only">{$t('profileCard.editDisplayName')}:</span>
      {/if}
      {displayName}
    {:else if onpick}
      {@render addText($t('profileCard.addDisplayName'))}
    {:else if placeholders}
      <span
        class="mt-3 block h-4 w-32 max-w-full rounded bg-slate-200 md:mt-2 dark:bg-zinc-800"
      ></span>
    {:else if handle}
      @{handle}
    {/if}
  </svelte:element>
  {#if handle && (displayName || placeholders || onpick)}
    <span
      class="min-w-0 truncate pr-4 pl-3 text-sm leading-5 text-slate-600 [grid-area:handle] md:pt-0.5 dark:text-zinc-400"
      style:animation={displayName ? animation : undefined}
    >
      @{handle}
    </span>
  {:else if placeholders}
    <span class="pt-1.5 pr-4 pl-3 [grid-area:handle]">
      <span
        class="block h-3 w-20 max-w-full rounded bg-slate-200 dark:bg-zinc-800"
      ></span>
    </span>
  {/if}

  <svelte:element
    this={onpick ? 'button' : 'span'}
    class={[slot('description'), 'min-w-0']}
    data-active={active === 'description' ? '' : undefined}
    {...pickable('description')}
  >
    {#if bio}
      {#if onpick}
        <span class="sr-only">{$t('profileCard.editBio')}:</span>
      {/if}
      <span
        class="line-clamp-2 text-sm leading-5 whitespace-pre-wrap break-words md:line-clamp-3"
        style:animation
      >
        {collapseBlankLines(bio)}
      </span>
    {:else if onpick}
      {@render addText($t('profileCard.addBio'))}
    {:else if placeholders}
      <span class="flex flex-col gap-2 pt-0.5 md:pt-1">
        <span
          class="block h-3 w-full rounded bg-slate-200 dark:bg-zinc-800"
        ></span>
        <span
          class="block h-3 w-2/3 rounded bg-slate-200 dark:bg-zinc-800"
        ></span>
      </span>
    {:else if showEmptyBio}
      <span class="text-sm leading-5 text-slate-500 dark:text-zinc-500">
        {$t('profileCard.noBio')}
      </span>
    {/if}
  </svelte:element>
</div>

{#snippet hoverShade(shape: string)}
  <!-- Darkens the picture on hover so the slot reads as clickable. -->
  <span
    class={[
      shape,
      'pointer-events-none absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/25',
    ]}
    aria-hidden="true"
  ></span>
{/snippet}

{#snippet imageBadge(existing: boolean, position: string)}
  <span
    class="absolute {position} grid size-5 place-items-center rounded-full bg-slate-900/80 text-white shadow ring-2 ring-white/70 transition-colors group-hover:bg-blue-600 group-hover:ring-white dark:bg-zinc-100/90 dark:text-zinc-900 dark:group-hover:bg-blue-500 dark:group-hover:text-white"
    aria-hidden="true"
  >
    <Icon src={existing ? Pencil : Plus} size="12" />
  </span>
{/snippet}

{#snippet addText(text: string)}
  <span
    class="inline-flex items-center gap-1 py-1 text-sm leading-5 font-semibold tracking-normal text-slate-500 dark:text-zinc-400"
  >
    <Icon src={Plus} size="16" />
    {text}
  </span>
{/snippet}
