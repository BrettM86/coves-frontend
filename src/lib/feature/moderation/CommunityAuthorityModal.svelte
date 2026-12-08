<script lang="ts" generics="Item">
  import { t } from '$lib/app/state/i18n'
  import { Modal } from '$lib/ui/kit'
  import CommunityAuthorityForm from './CommunityAuthorityForm.svelte'
  import {
    communityActionKey,
    type CommunityActionRequest,
  } from './moderation.svelte'

  type Props = { open: boolean } & CommunityActionRequest<Item>

  let { open = $bindable(), ...request }: Props = $props()
  let loading = $state(false)
</script>

<Modal
  bind:open
  title={$t(
    `moderation.communityAction.${communityActionKey(request.mode)}.title`,
  )}
  dismissable={!loading}
>
  <CommunityAuthorityForm bind:open bind:loading {...request} />
</Modal>
