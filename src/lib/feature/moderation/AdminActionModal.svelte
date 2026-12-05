<script lang="ts">
  import AdminAuthorityModal from './AdminAuthorityModal.svelte'
  import AuthorityChoiceModal from './AuthorityChoiceModal.svelte'
  import CommunityAuthorityModal from './CommunityAuthorityModal.svelte'
  import CommunityBanModal from './CommunityBanModal.svelte'
  import type { ModerationActionRequest } from './moderation.svelte'

  // The item type is erased here as it is in the modal store; each mode's
  // modal is generic over it.
  type Props = { open: boolean } & ModerationActionRequest<any>

  let { open = $bindable(), ...request }: Props = $props()
</script>

{#if request.authority === 'community' && request.mode === 'ban'}
  <CommunityBanModal bind:open {...request} />
{:else if request.authority === 'community'}
  <CommunityAuthorityModal bind:open {...request} />
{:else if request.authority === 'choice'}
  <AuthorityChoiceModal bind:open {...request} />
{:else}
  <AdminAuthorityModal bind:open {...request} />
{/if}
