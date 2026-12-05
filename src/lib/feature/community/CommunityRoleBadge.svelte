<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import type { ClassValue } from 'svelte/elements'
  import { communityRoleLabelKey } from './moderators'

  interface Props {
    role?: string
    class?: ClassValue
  }

  let { role, class: clazz = '' }: Props = $props()

  const labelKey = $derived(role ? communityRoleLabelKey(role) : undefined)
</script>

<!--
  @component
  The viewer's own role in a community ("Owner" / "Moderator"). Renders
  nothing for no role or a role this client does not know.
-->
{#if labelKey}
  <span
    data-testid="community-role-badge"
    class={[
      'shrink-0 rounded-full border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700 dark:border-zinc-700 dark:text-zinc-300',
      clazz,
    ]}
  >
    {$t(labelKey)}
  </span>
{/if}
