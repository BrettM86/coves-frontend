<script lang="ts">
  import CommunityTeam from '$lib/feature/community/CommunityTeam.svelte'
  import type { PageData } from './$types'

  interface Props {
    data: PageData
  }

  let { data }: Props = $props()
</script>

<!-- A different community's team starts over rather than reusing this one's rows. -->
{#key data.community.did}
  <CommunityTeam
    community={data.community}
    instanceAdmin={data.instanceAdmin}
  />
{/key}
