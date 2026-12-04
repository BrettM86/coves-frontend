<script lang="ts">
  // Two DiceBear-fallback avatars with the same seed on one page, so a test
  // can check their SVG ids are stable across renders and never collide.
  import Avatar from './Avatar.svelte'
</script>

<Avatar url={undefined} alt="Same Name" width={32} />
<Avatar url={undefined} alt="Same Name" width={32} />
