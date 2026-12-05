<script lang="ts">
  // Mounts the real banner with props the test can change after mount, the
  // way the community page's data changes on a reload or a navigation.
  import type { CommunityViewerInvitation } from '$lib/api/coves/types'
  import type { DID } from '$lib/types/atproto'
  import CommunityInvitationBanner from './CommunityInvitationBanner.svelte'

  interface BannerProps {
    community: DID
    invitation?: CommunityViewerInvitation
    marker?: boolean
  }

  let { initial }: { initial: BannerProps } = $props()
  // svelte-ignore state_referenced_locally
  let current = $state<BannerProps>(initial)

  export function setProps(next: BannerProps): void {
    current = next
  }
</script>

<CommunityInvitationBanner
  community={current.community}
  invitation={current.invitation}
  marker={current.marker}
/>
