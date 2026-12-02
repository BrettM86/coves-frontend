<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Header, Tabs } from '$lib/ui/layout'

  let { data, children } = $props()
</script>

{#if data.communityCreation === 'allowed'}
  <Tabs
    margin={false}
    routes={[
      {
        href: '/create/post',
        name: $t('nav.create.post'),
      },
      {
        href: '/create/community',
        name: $t('nav.create.community'),
      },
    ]}
  />
{/if}

<Header pageHeader>
  {$t('nav.create.label')}
</Header>

{@render children?.()}
