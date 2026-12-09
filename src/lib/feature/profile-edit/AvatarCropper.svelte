<script lang="ts">
  import ImageCropper, {
    type ImageCropVariant,
  } from '$lib/feature/image-upload/ImageCropper.svelte'

  interface Props {
    file: File
    kind?: ImageCropVariant
    oncancel: () => void
    oncropped: (file: File) => void
  }

  let { file, kind = 'avatar', oncancel, oncropped }: Props = $props()
</script>

<ImageCropper
  {file}
  variant={kind}
  tooLargeKey={kind === 'banner'
    ? 'form.profile.bannerTooLarge'
    : 'form.profile.avatarTooLarge'}
  {oncancel}
  {oncropped}
/>
