<script lang="ts" generics="Item">
  import { t } from '$lib/app/state/i18n'
  import { Modal } from '$lib/ui/kit'
  import AdminAuthorityForm from './AdminAuthorityForm.svelte'
  import { adminActionTitle } from './admin-action'
  import type { AdminActionRequest } from './moderation.svelte'

  type Props = { open: boolean } & AdminActionRequest<Item>

  let { open = $bindable(), ...request }: Props = $props()
  let loading = $state(false)
</script>

<Modal
  bind:open
  title={$t(adminActionTitle(request.mode, request.subject.kind))}
  dismissable={!loading}
>
  <AdminAuthorityForm bind:open bind:loading {...request} />
</Modal>
