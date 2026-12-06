<script lang="ts">
  import ImageCropper from '$lib/feature/image-upload/ImageCropper.svelte'

  interface Props {
    file: File
    oncancel: () => void
    oncropped: (file: File) => void
  }

  let { file, oncancel, oncropped }: Props = $props()
</script>

<ImageCropper
  {file}
  variant="avatar"
  tooLargeKey="form.profile.avatarTooLarge"
  {oncancel}
  {oncropped}
/>
