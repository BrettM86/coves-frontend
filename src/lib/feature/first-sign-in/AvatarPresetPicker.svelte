<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import {
    DEFAULT_AVATAR_PALETTE,
    DEFAULT_AVATAR_POOL,
    defaultAvatarUrl,
  } from '$lib/app/util/default-avatar'
  import { Check, Icon } from '$lib/ui/kit/icon'
  import { Button, Modal } from '$lib/ui/kit'
  import { onDestroy, tick, untrack } from 'svelte'

  interface Props {
    initialSlug: string
    initialTint: string
    onapply: (file: File, slug: string, tint: string) => void
    oncancel: () => void
  }
  let { initialSlug, initialTint, onapply, oncancel }: Props = $props()
  let slug = $state(untrack(() => initialSlug))
  let tint = $state(untrack(() => initialTint))
  let open = $state(true)
  let working = $state(false)
  let failed = $state(false)
  let destroyed = false
  onDestroy(() => {
    destroyed = true
  })

  async function close(callback: () => void) {
    open = false
    await tick()
    if (!destroyed) callback()
  }

  async function apply() {
    if (working) return
    working = true
    failed = false
    try {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      // Same-origin path, so the canvas stays readable when the page is
      // served from another origin than PUBLIC_INSTANCE_URL. In production
      // it redirects to the media host, which allows any origin.
      image.src = defaultAvatarUrl(slug, null)
      await image.decode()
      if (destroyed || !open) return
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 512
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.fillStyle = tint
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
      )
      if (!blob) throw new Error('Avatar encoding failed')
      if (destroyed || !open) return
      const file = new File([blob], slug + '.png', { type: 'image/png' })
      await close(() => onapply(file, slug, tint))
    } catch (error) {
      log.warn('Preset avatar could not be prepared', error)
      failed = true
      working = false
    }
  }
</script>

<Modal
  bind:open
  title={$t('firstSignIn.changeAvatar')}
  dismissable={!working}
  ondismissed={oncancel}
>
  <div data-testid="avatar-preset-picker" class="flex flex-col gap-4">
    <div
      class="flex items-center gap-4 rounded-xl bg-slate-100 p-3 dark:bg-zinc-900"
    >
      <img
        src={defaultAvatarUrl(slug)}
        alt=""
        style:background-color={tint}
        class="size-20 shrink-0 rounded-full object-cover shadow-sm"
      />
      <div class="flex min-w-0 flex-col gap-2">
        <span class="font-semibold capitalize">
          {slug.replaceAll('-', ' ')}
        </span>
        <fieldset disabled={working} class="min-w-0">
          <legend class="text-sm">{$t('firstSignIn.backgroundColor')}</legend>
          <div class="mt-1 flex flex-wrap gap-1">
            {#each Object.entries(DEFAULT_AVATAR_PALETTE) as [name, color]}
              {@const colorName = $t(`firstSignIn.tint${name}`)}
              <label class="relative cursor-pointer" title={colorName}>
                <input
                  type="radio"
                  name="avatar-tint"
                  value={color}
                  bind:group={tint}
                  aria-label={colorName}
                  class="peer sr-only"
                />
                <span
                  aria-hidden="true"
                  style:background-color={color}
                  class="grid size-7 place-items-center rounded-full border border-black/15 text-slate-900 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600 dark:peer-focus-visible:outline-blue-400"
                >
                  {#if tint === color}<Icon src={Check} size="16" />{/if}
                </span>
              </label>
            {/each}
          </div>
        </fieldset>
      </div>
    </div>
    <fieldset disabled={working} class="min-w-0">
      <legend class="sr-only">{$t('firstSignIn.changeAvatar')}</legend>
      <div
        class="grid max-h-[36dvh] grid-cols-5 gap-2 overflow-y-auto p-1 sm:grid-cols-7"
      >
        {#each DEFAULT_AVATAR_POOL as picture}
          <label
            class="relative cursor-pointer"
            title={picture.replaceAll('-', ' ')}
          >
            <input
              type="radio"
              name="avatar-illustration"
              value={picture}
              bind:group={slug}
              aria-label={picture.replaceAll('-', ' ')}
              data-avatar-slug={picture}
              class="peer sr-only"
            />
            <img
              src={defaultAvatarUrl(picture)}
              alt=""
              loading="lazy"
              style:background-color={tint}
              class="aspect-square w-full rounded-full object-cover peer-checked:ring-2 peer-checked:ring-primary-700 peer-checked:ring-offset-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 dark:peer-checked:ring-primary-300 dark:ring-offset-zinc-950"
            />
            {#if slug === picture}
              <span
                aria-hidden="true"
                class="absolute bottom-0 right-0 grid size-4 place-items-center rounded-full bg-slate-900 text-white"
              >
                <Icon src={Check} size="12" />
              </span>
            {/if}
          </label>
        {/each}
      </div>
    </fieldset>
    {#if failed}<p role="alert" class="text-sm text-red-700 dark:text-red-400">
        {$t('firstSignIn.avatarPickerError')}
      </p>{/if}
    <div class="flex gap-2">
      <Button
        class="flex-1"
        size="lg"
        disabled={working}
        data-testid="avatar-preset-cancel"
        onclick={() => close(oncancel)}
      >
        {$t('common.cancel')}
      </Button>
      <Button
        class="flex-1"
        size="lg"
        color="primary"
        loading={working}
        disabled={working}
        data-testid="avatar-preset-apply"
        onclick={apply}
      >
        {$t('firstSignIn.useAvatar')}
      </Button>
    </div>
  </div>
</Modal>
