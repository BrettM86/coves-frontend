<script lang="ts">
  import CommunityBansList from '$lib/feature/community/CommunityBansList.svelte'
  import type { PageData } from './$types'

  interface Props {
    data: PageData
  }

  let { data }: Props = $props()
</script>

<!-- A different community's list starts over rather than reusing this one's rows. -->
{#key data.community.did}
  <CommunityBansList community={data.community} />
{/key}
