<script module lang="ts">
  export type ImageCropVariant = 'avatar' | 'banner'
</script>

<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Button, Modal } from '$lib/ui/kit'
  import { onDestroy, tick } from 'svelte'
  import type Cropper from 'cropperjs'

  type ImageCropError = 'too-large' | 'failed'

  interface Props {
    file: File
    variant?: ImageCropVariant
    /** Message key shown when no encoding fits under the variant's size limit. */
    tooLargeKey: string
    oncancel: () => void
    oncropped: (file: File) => void
  }

  let {
    file,
    variant = 'avatar',
    tooLargeKey,
    oncancel,
    oncropped,
  }: Props = $props()

  const instructionsId = $props.id()

  const variants: Record<
    ImageCropVariant,
    {
      aspectRatio: number
      width: number
      height: number
      maxBytes: number
      titleKey: string
      sourceAltKey: string
      fallbackName: string
      circular: boolean
    }
  > = {
    avatar: {
      aspectRatio: 1,
      width: 1024,
      height: 1024,
      maxBytes: 1_000_000,
      titleKey: 'form.profile.cropAvatar',
      sourceAltKey: 'form.profile.cropSource',
      fallbackName: 'avatar',
      circular: true,
    },
    banner: {
      aspectRatio: 3,
      width: 1500,
      height: 500,
      maxBytes: 2_000_000,
      titleKey: 'community.general.cropBanner',
      sourceAltKey: 'community.general.cropBannerSource',
      fallbackName: 'banner',
      circular: false,
    },
  }

  const config = $derived(variants[variant])

  let open = $state(true)
  let ready = $state(false)
  let working = $state(false)
  let cropError = $state<ImageCropError>()
  let sourceUrl = $state<string>()
  let cropContainer: HTMLDivElement | undefined = $state()
  let cropImage: HTMLImageElement | undefined = $state()
  let cropper: Cropper | undefined
  let destroyed = false

  function cropperTemplate(aspectRatio: number): string {
    return `
      <cropper-canvas background>
        <cropper-image rotatable scalable skewable translatable></cropper-image>
        <cropper-shade hidden></cropper-shade>
        <cropper-handle action="select" plain></cropper-handle>
        <cropper-selection
          initial-aspect-ratio="${aspectRatio}"
          aspect-ratio="${aspectRatio}"
          initial-coverage="0.8"
          movable
          resizable
          keyboard
          outlined
        >
          <cropper-grid role="grid" bordered covered></cropper-grid>
          <cropper-crosshair centered></cropper-crosshair>
          <cropper-handle action="move" theme-color="rgba(255, 255, 255, 0.35)"></cropper-handle>
          <cropper-handle action="n-resize"></cropper-handle>
          <cropper-handle action="e-resize"></cropper-handle>
          <cropper-handle action="s-resize"></cropper-handle>
          <cropper-handle action="w-resize"></cropper-handle>
          <cropper-handle action="ne-resize"></cropper-handle>
          <cropper-handle action="nw-resize"></cropper-handle>
          <cropper-handle action="se-resize"></cropper-handle>
          <cropper-handle action="sw-resize"></cropper-handle>
        </cropper-selection>
      </cropper-canvas>
    `
  }

  $effect(() => {
    if (typeof URL.createObjectURL !== 'function') return
    const url = URL.createObjectURL(file)
    sourceUrl = url
    return () => URL.revokeObjectURL(url)
  })

  onDestroy(() => {
    destroyed = true
    cropper?.destroy()
  })

  async function initializeCropper(): Promise<void> {
    if (!cropImage || !cropContainer || cropper) return
    const { aspectRatio } = config
    try {
      const { default: CropperClass } = await import('cropperjs')
      if (destroyed || !cropImage || !cropContainer) return
      cropper = new CropperClass(cropImage, {
        container: cropContainer,
        template: cropperTemplate(aspectRatio),
      })
      const selection = cropper.getCropperSelection()
      if (!selection) throw new Error('Crop selection is unavailable')
      selection.aspectRatio = aspectRatio
      selection.initialAspectRatio = aspectRatio
      selection.keyboard = true
      ready = true
    } catch {
      cropError = 'failed'
    }
  }

  function handleImageError(): void {
    ready = false
    cropError = 'failed'
  }

  function canvasBlob(
    canvas: HTMLCanvasElement,
    type: 'image/webp' | 'image/jpeg',
    quality: number,
  ): Promise<Blob> {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob)
          else reject(new Error('The cropped image could not be encoded'))
        },
        type,
        quality,
      )
    })
  }

  async function close(callback: () => void): Promise<void> {
    if (destroyed) return
    open = false
    await tick()
    if (destroyed) return
    callback()
  }

  async function applyCrop(): Promise<void> {
    if (!cropper || working) return
    const selection = cropper.getCropperSelection()
    if (!selection) return

    const { width, height, maxBytes, fallbackName } = config
    working = true
    cropError = undefined
    try {
      const canvas = await selection.$toCanvas({ width, height })
      let blob: Blob | undefined
      for (const type of ['image/webp', 'image/jpeg'] as const) {
        for (const quality of [0.9, 0.75, 0.6]) {
          blob = await canvasBlob(canvas, type, quality)
          if (destroyed) return
          if (blob.size <= maxBytes) break
          // Safari returns PNG when WebP encoding is unavailable; quality has
          // no effect on that fallback, so move directly to JPEG.
          if (type === 'image/webp' && blob.type !== 'image/webp') break
        }
        if (blob && blob.size <= maxBytes) break
      }
      if (!blob) throw new Error('The cropped image could not be encoded')
      if (blob.size > maxBytes) {
        cropError = 'too-large'
        working = false
        return
      }

      const baseName = file.name.replace(/\.[^.]+$/, '') || fallbackName
      const outputType =
        blob.type === 'image/webp' || blob.type === 'image/jpeg'
          ? blob.type
          : 'image/png'
      const extension =
        outputType === 'image/webp'
          ? 'webp'
          : outputType === 'image/jpeg'
            ? 'jpg'
            : 'png'
      const cropped = new File([blob], `${baseName}-cropped.${extension}`, {
        type: outputType,
        lastModified: Date.now(),
      })
      await close(() => oncropped(cropped))
    } catch {
      if (destroyed) return
      cropError = 'failed'
      working = false
    }
  }
</script>

<Modal
  bind:open
  title={$t(config.titleKey)}
  closeLabel={$t('common.close')}
  dismissable={!working}
  ondismissed={oncancel}
  class="max-w-xl"
>
  <p id={instructionsId} class="text-sm text-slate-600 dark:text-zinc-400">
    {$t('form.profile.cropInstructions')}
  </p>

  <div
    bind:this={cropContainer}
    role="group"
    aria-label={$t(config.titleKey)}
    aria-describedby={instructionsId}
    class={[
      'image-crop-stage mt-2 overflow-hidden rounded-xl bg-zinc-950',
      config.circular && 'circular',
    ]}
  >
    {#if sourceUrl}
      <img
        bind:this={cropImage}
        src={sourceUrl}
        alt={$t(config.sourceAltKey)}
        onload={initializeCropper}
        onerror={handleImageError}
        class="block max-w-full"
      />
    {/if}
  </div>

  {#if cropError}
    <p role="alert" class="text-sm text-red-700 dark:text-red-300">
      {$t(cropError === 'too-large' ? tooLargeKey : 'form.profile.cropFailed')}
    </p>
  {/if}

  <div class="mt-2 flex gap-2">
    <Button
      size="lg"
      class="flex-1"
      disabled={working}
      onclick={() => void close(oncancel)}
    >
      {$t('common.cancel')}
    </Button>
    <Button
      size="lg"
      color="primary"
      class="flex-1"
      loading={working}
      disabled={!ready || working}
      onclick={applyCrop}
    >
      {$t('form.profile.applyCrop')}
    </Button>
  </div>
</Modal>

<style>
  .image-crop-stage {
    height: min(60vh, 26rem);
    min-height: 18rem;
  }

  .image-crop-stage :global(cropper-canvas) {
    width: 100%;
    height: 100%;
  }

  .image-crop-stage.circular :global(cropper-selection) {
    border-radius: 9999px;
  }

  @media (max-height: 640px) {
    .image-crop-stage {
      height: 52vh;
      min-height: 12rem;
    }
  }
</style>
