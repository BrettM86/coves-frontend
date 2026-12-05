<script lang="ts">
  import CommunityReportQueue from '$lib/feature/community/CommunityReportQueue.svelte'
  import type { PageData } from './$types'

  interface Props {
    data: PageData
  }

  let { data }: Props = $props()
</script>

<!-- A different community's queue starts over rather than reusing this one's entries. -->
{#key data.community.did}
  <CommunityReportQueue community={data.community} />
{/key}
