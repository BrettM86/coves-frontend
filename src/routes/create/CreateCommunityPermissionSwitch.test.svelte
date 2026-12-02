<script lang="ts">
  // Mounts the real create-community page with a permission the test can
  // change after mount, as a layout re-run (such as a session expiry) does.
  import Page from './community/+page.svelte'

  type CommunityCreation = 'allowed' | 'denied' | 'unknown'

  let { initial }: { initial: CommunityCreation } = $props()
  // svelte-ignore state_referenced_locally
  let communityCreation = $state(initial)

  export function setCommunityCreation(next: CommunityCreation): void {
    communityCreation = next
  }
</script>

<Page data={{ communityCreation } as never} />
