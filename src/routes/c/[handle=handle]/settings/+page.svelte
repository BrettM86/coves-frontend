<script lang="ts">
  import CommunityGeneralSettings from '$lib/feature/community/CommunityGeneralSettings.svelte'
  import type { PageData } from './$types'

  interface Props {
    data: PageData
  }

  let { data }: Props = $props()
</script>

<!-- A different community's settings start over rather than reusing this form. -->
{#key data.community.did}
  <CommunityGeneralSettings community={data.community} />
{/key}
