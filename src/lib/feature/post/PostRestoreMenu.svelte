<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Button, Menu, MenuButton } from '$lib/ui/kit'
  import { Ellipsis, RotateCcw } from '$lib/ui/kit/icon'

  let { onRestore }: { onRestore: () => void } = $props()
</script>

<Menu placement="bottom-end">
  {#snippet target(attachment)}
    <Button
      {@attach attachment}
      title={$t('post.actions.more.label')}
      color="tertiary"
      rounding="pill"
      size="square-md"
      class="text-slate-600 dark:text-zinc-400"
      icon={Ellipsis}
    ></Button>
  {/snippet}
  <MenuButton onclick={onRestore} icon={RotateCcw}>
    {$t('moderation.adminAction.restore.menu')}
  </MenuButton>
</Menu>
