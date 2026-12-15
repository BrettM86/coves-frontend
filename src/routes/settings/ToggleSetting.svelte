<script lang="ts">
  import { t } from '$lib/app/state/i18n'
  import { Badge, Switch } from '$lib/ui/kit'
  import {
    Icon,
    type IconSource,
    Monitor,
    Smartphone,
    Tablet,
  } from '$lib/ui/kit/icon'
  interface Props {
    title: string
    description?: string | undefined
    checked?: boolean
    beta?: boolean
    supportedPlatforms?: {
      desktop: boolean
      tablet: boolean
      mobile: boolean
    }
    icon?: IconSource
  }

  let {
    title,
    description = undefined,
    checked = $bindable(false),
    beta = false,
    supportedPlatforms = {
      desktop: true,
      tablet: true,
      mobile: true,
    },
    icon,
  }: Props = $props()
</script>

<li
  class="flex flex-col w-full justify-between gap-x-2 max-w-full setting @container/setting"
>
  {#if Object.values(supportedPlatforms).some((v) => v == false) || beta}
    <div class="flex items-center gap-2 flex-wrap">
      {#if beta}
        <Badge>Beta</Badge>
      {/if}
      {#if Object.values(supportedPlatforms).some((v) => v == false)}
        {#if supportedPlatforms.desktop}
          <Badge>
            {#snippet icon()}
              <Icon src={Monitor} size="14" />
            {/snippet}
            {$t('settings.desktop')}
          </Badge>
        {/if}
        {#if supportedPlatforms.tablet}
          <Badge>
            {#snippet icon()}
              <Icon src={Tablet} size="14" />
            {/snippet}
            {$t('settings.tablet')}
          </Badge>
        {/if}
        {#if supportedPlatforms.mobile}
          <Badge>
            {#snippet icon()}
              <Icon src={Smartphone} size="14" />
            {/snippet}
            {$t('settings.mobile')}
          </Badge>
        {/if}
      {/if}
    </div>
  {/if}
  <div class="flex @md/setting:flex-row gap-3">
    {#if icon}
      <Icon src={icon} size="32" class="setting-icon" />
    {/if}
    <Switch
      bind:checked
      class="flex-row-reverse items-center w-full"
      labelClass="flex-1 mr-auto"
    >
      <span class="font-medium text-base">{title}</span>
      {#if description}
        <p class="text-muted text-sm">
          {description}
        </p>
      {/if}
    </Switch>
  </div>
</li>
