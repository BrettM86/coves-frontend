<script lang="ts" generics="Item">
  import { coves } from '$lib/api/client.svelte'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { Button, Modal } from '$lib/ui/kit'
  import { untrack } from 'svelte'
  import AdminAuthorityForm from './AdminAuthorityForm.svelte'
  import CommunityAuthorityForm from './CommunityAuthorityForm.svelte'
  import { adminActionTitle } from './admin-action'
  import {
    communityActionKey,
    type AuthorityChoiceRequest,
  } from './moderation.svelte'

  type Props = { open: boolean } & AuthorityChoiceRequest<Item>
  type Authority = 'community' | 'admin'

  let { open = $bindable(), ...request }: Props = $props()

  const choice = untrack(() => ({ ...request }))
  const options: { value: Authority; label: string }[] = [
    { value: 'community', label: 'moderation.authorityChoice.community' },
    { value: 'admin', label: 'moderation.authorityChoice.admin' },
  ]

  // Unset until the default is settled; the form, and its Confirm, waits.
  let authority = $state<Authority | undefined>()
  let loading = $state(false)
  let locked = $state(false)

  // Community when the viewer holds a role in the item's community; Coves
  // admin otherwise, including when the role lookup fails.
  async function defaultAuthority(): Promise<Authority> {
    const viewer =
      profile.current?.type === 'authenticated'
        ? profile.current.did
        : undefined
    if (!choice.community || !viewer) return 'admin'
    try {
      const { roles } = await coves().getActorRoles({ actor: viewer })
      return roles.some((role) => role.community === choice.community)
        ? 'community'
        : 'admin'
    } catch (error) {
      log.warn(
        '[AuthorityChoiceModal] Role lookup failed',
        error instanceof XrpcError
          ? error.errorName
          : error instanceof Error
            ? error.name
            : 'UnknownError',
      )
      return 'admin'
    }
  }

  defaultAuthority().then((value) => {
    authority ??= value
  })

  const actionKey = communityActionKey(choice.communityAction.mode)
  const title = $derived(
    authority === 'community'
      ? `moderation.communityAction.${actionKey}.title`
      : adminActionTitle(choice.admin.mode, choice.admin.subject.kind),
  )
</script>

<Modal bind:open title={$t(title)} dismissable={!loading}>
  <div class="flex flex-col gap-4">
    <fieldset class="flex flex-col gap-2">
      <legend class="text-sm font-medium text-slate-900 dark:text-zinc-100">
        {$t('moderation.authorityChoice.label')}
      </legend>
      <div class="flex gap-2">
        {#each options as option (option.value)}
          <label
            class="flex flex-1 items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-zinc-800"
          >
            <input
              type="radio"
              name="authority-choice"
              value={option.value}
              bind:group={authority}
              disabled={locked}
              class="accent-primary-900 dark:accent-primary-100"
            />
            <span class="text-sm">{$t(option.label)}</span>
          </label>
        {/each}
      </div>
    </fieldset>
    <!-- Remounting on a switch gives each authority a fresh form and submission. -->
    {#key authority}
      {#if authority === 'community'}
        <CommunityAuthorityForm
          bind:open
          bind:loading
          bind:locked
          {...choice.communityAction}
        />
      {:else if authority === 'admin'}
        <AdminAuthorityForm
          bind:open
          bind:loading
          bind:locked
          {...choice.admin}
        />
      {:else}
        <div class="flex gap-2">
          <Button size="lg" class="flex-1" onclick={() => (open = false)}>
            {$t('common.cancel')}
          </Button>
          <Button size="lg" color="primary" class="flex-1" disabled>
            {$t(`moderation.communityAction.${actionKey}.confirm`)}
          </Button>
        </div>
      {/if}
    {/key}
  </div>
</Modal>
