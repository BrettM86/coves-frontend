<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'
  import covesMascotUrl from '$lib/assets/lil_dude.svg'
  import Avatar from '$lib/ui/generic/Avatar.svelte'
  import Blobs from '$lib/ui/generic/Blobs.svelte'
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
    ]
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

  <div
    class={[slot('banner'), 'overflow-hidden']}
    data-active={active === 'banner' ? '' : undefined}
  >
    {#if banner}
      <img src={banner} alt="" class="size-full object-cover" style:animation />
    {:else if placeholders}
      <span class="block size-full bg-slate-200 dark:bg-zinc-800"></span>
    {:else}
      <div class="size-full scale-150">
        <Blobs seed={handle ?? did ?? 'coves'} />
      </div>
    {/if}
  </div>

  <span
    class={[
      slot('avatar'),
      'relative border-3 border-slate-50 dark:border-zinc-950',
      !placeholders && 'shadow-md',
    ]}
    data-active={active === 'avatar' ? '' : undefined}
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
  </span>

  <span
    class={[
      slot('displayName'),
      'min-w-0 truncate text-xl leading-7 font-bold tracking-tight',
    ]}
    data-active={active === 'displayName' ? '' : undefined}
    style:animation={displayName ? animation : undefined}
  >
    {#if displayName}
      {displayName}
    {:else if placeholders}
      <span
        class="mt-3 block h-4 w-32 max-w-full rounded bg-slate-200 md:mt-2 dark:bg-zinc-800"
      ></span>
    {:else if handle}
      @{handle}
    {/if}
  </span>
  {#if handle && (displayName || placeholders)}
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

  <span
    class={[slot('description'), 'min-w-0']}
    data-active={active === 'description' ? '' : undefined}
  >
    {#if bio}
      <span
        class="line-clamp-2 text-sm leading-5 whitespace-pre-wrap break-words md:line-clamp-3"
        style:animation
      >
        {collapseBlankLines(bio)}
      </span>
    {:else if placeholders}
      <span class="flex flex-col gap-2 pt-0.5 md:pt-1">
        <span
          class="block h-3 w-full rounded bg-slate-200 dark:bg-zinc-800"
        ></span>
        <span
          class="block h-3 w-2/3 rounded bg-slate-200 dark:bg-zinc-800"
        ></span>
      </span>
    {/if}
  </span>
</div>
