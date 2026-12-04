<script lang="ts">
  import { isImageSourceUrl, withPreset } from '$lib/api/coves/image-proxy'
  import { defaultAvatar } from '$lib/app/util/default-avatar'
  import { createAvatar } from '@dicebear/core'
  import * as initials from '@dicebear/initials'
  import type { ClassValue } from 'svelte/elements'

  interface Props {
    url: string | undefined
    alt?: string
    title?: string
    circle?: boolean | null
    width: number
    style?: string
    class?: ClassValue
    /** A user's DID: their fallback is the default avatar, not DiceBear. */
    did?: string
  }

  let {
    url,
    alt = '',
    title = '',
    circle = true,
    width,
    style = '',
    class: clazz = '',
    did,
    ...rest
  }: Props = $props()

  // Prefixes the DiceBear SVG's ids. `$props.id()` matches between server
  // render and hydration and differs per instance, so two same-seed avatars
  // on one page never resolve `url(#id)` to each other's gradient or mask.
  const svgIdPrefix = $props.id()
  // The id forms DiceBear emits, plus `href="#id"` references.
  const SVG_ID_REFERENCE = /(id="|url\(#|href="#)([a-z0-9_-]+)([")])/gi

  // `avatar_small` is 360px square: enough for a 120px avatar even on a 3x
  // screen. Only larger avatars offer the 1000px `avatar` to dense screens,
  // avoiding ~10x extra bytes on small feed/thread avatars for no visible gain.
  const LARGE_AVATAR_MIN_WIDTH = 121
  // A server-supplied URL the image gate refuses renders the fallback. A
  // same-origin image proxy path (one leading `/`, so never `//host/...`) is
  // also allowed.
  const RELATIVE_PROXY_PATH = /^\/img\/[a-z_]+\/plain\/did:[^/\\%\s,]+\/[^/?#\\%\s,]+$/
  let imageUrl = $derived(
    url && (isImageSourceUrl(url) || RELATIVE_PROXY_PATH.test(url))
      ? url
      : undefined,
  )
  let smallURL = $derived(withPreset(imageUrl ?? '', 'avatar_small'))
  let srcset = $derived(
    width >= LARGE_AVATAR_MIN_WIDTH
      ? `${smallURL} 1x, ${withPreset(imageUrl ?? '', 'avatar')} 2x`
      : undefined,
  )

  let imgError = $state(false)
  let defaultImageError = $state(false)

  $effect(() => {
    // Reset error state when url or did changes
    void url
    void did
    imgError = false
    defaultImageError = false
  })

  // An empty DID gets a plain Mist circle.
  const MIST = '#DCE0EA'
  let fallbackAvatar = $derived(did ? defaultAvatar(did) : undefined)
  let rounding = $derived(
    circle === true ? 'rounded-full' : circle === false ? 'rounded-lg' : '',
  )
</script>

{#if imageUrl && !imgError}
  <img
    {...rest}
    loading="lazy"
    decoding="async"
    {srcset}
    src={smallURL}
    onerror={() => (imgError = true)}
    alt=""
    {width}
    {title}
    class={[
      'aspect-square object-cover overflow-hidden shrink-0',
      circle === true ? 'rounded-full' : circle === false ? 'rounded-lg' : '',

      clazz,
    ]}
    style="width: {width}px; height: {width}px; {style}"
  />
{:else if did !== undefined}
  <div
    {title}
    style="width: {width}px; height: {width}px; background-color: {fallbackAvatar?.tint ??
      MIST};"
    class={['aspect-square overflow-hidden shrink-0', rounding, clazz]}
  >
    {#if fallbackAvatar && !defaultImageError}
      <img
        src={fallbackAvatar.url}
        alt=""
        loading="lazy"
        decoding="async"
        onerror={() => (defaultImageError = true)}
        class="w-full h-full object-cover"
      />
    {/if}
  </div>
{:else}
  <div
    style="width: {width}px; height: {width}px;"
    class={[
      'aspect-square object-cover overflow-hidden shrink-0',
      circle === true ? 'rounded-full' : circle === false ? 'rounded-lg' : '',
      clazz,
    ]}
  >
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- DiceBear-generated SVG; the library XML-escapes its seed input -->
    {@html createAvatar(initials, {
      seed: alt,
      backgroundType: ['gradientLinear'],
      fontWeight: 800,
      randomizeIds: false,
      chars: 1,
      scale: 125,
      textColor: ['fff', '000'],
      backgroundColor: [
        '7B68EE',
        'FF6347',
        '20B2AA',
        'DDA0DD',
        'F0E68C',
        'FF1493',
        '4682B4',
        '32CD32',
        'FFB6C1',
        '8B4513',
        '00CED1',
        '9370DB',
        'FFA500',
        '2E8B57',
        'DC143C',
        'BA55D3',
        '708090',
        'ADFF2F',
        'CD853F',
        '48D1CC',
      ],
    })
      .toString()
      .replace(
        SVG_ID_REFERENCE,
        (_match, before: string, id: string, after: string) =>
          `${before}${svgIdPrefix}-${id}${after}`,
      )}
  </div>
{/if}
