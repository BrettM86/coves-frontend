<script lang="ts">
  import type { IconProps } from '@lucide/svelte'
  let { size = 24, strokeWidth = 2, ...rest }: IconProps = $props()
</script>

<!-- Tabler share-3, matching the mobile share button. -->
<svg
  {...rest}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={strokeWidth}
  stroke-linejoin="round"
>
  <path
    d="M13 4v4c-6.575 1.028 -9.02 6.788 -10 12c-.037 .206 5.384 -5.962 10 -6v4l8 -7l-8 -7z"
  />
</svg>
