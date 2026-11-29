<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { toast } from '$lib/ui/kit'
  import {
    closeAdminAction,
    modals,
    type AdminActionRequest,
  } from './moderation.svelte'

  // Chunk loads can fail (e.g. a stale deploy); log, surface an error, and
  // close the modal so the UI isn't stuck, then rethrow into {:catch}.
  async function loadModal<T>(
    importer: Promise<T>,
    name: string,
    close: () => void,
  ): Promise<T> {
    try {
      return await importer
    } catch (err) {
      log.error(`[ModerationModals] Failed to load ${name}`, err)
      toast({ content: $t('error.unknown'), type: 'error' })
      close()
      throw err
    }
  }

  // Resolves with the request it was started for, so the mounted modal stays
  // bound to that request even after the store moves on to another one.
  async function loadAdminAction(request: AdminActionRequest<any>) {
    const { default: AdminActionModal } = await loadModal(
      import('./AdminActionModal.svelte'),
      'AdminActionModal',
      () => closeAdminAction(request),
    )
    return { AdminActionModal, request }
  }
</script>

<!--These weird await hacks are for lazy loading, better network performance-->
{#if modals.reporting.open}
  {#await loadModal(import('./ReportModal.svelte'), 'ReportModal', () => (modals.reporting.open = false)) then { default: ReportModal }}
    <ReportModal
      bind:open={modals.reporting.open}
      bind:item={modals.reporting.item}
    />
  {:catch}
    <!-- handled in loadModal -->
  {/await}
{/if}

{#if modals.adminAction.open && modals.adminAction.request}
  {#key modals.adminAction.request}
    {#await loadAdminAction(modals.adminAction.request) then { AdminActionModal, request }}
      <AdminActionModal
        bind:open={
          () =>
            modals.adminAction.request === request && modals.adminAction.open,
          (value) => {
            if (!value) closeAdminAction(request)
          }
        }
        {...request}
      />
    {:catch}
      <!-- handled in loadModal -->
    {/await}
  {/key}
{/if}
