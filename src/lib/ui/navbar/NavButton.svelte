<script lang="ts">
  import { page } from '$app/state'
  import { Button } from '$lib/ui/kit'
  import type { ButtonProps } from '$lib/ui/kit/button/Button.svelte'
  import type { Snippet } from 'svelte'
  import { Icon, type IconSource } from '$lib/ui/kit/icon'
  import type { ClassValue } from 'svelte/elements'

  interface Props extends ButtonProps {
    label: string
    icon?: IconSource | undefined
    href?: string | undefined
    adaptive?: boolean
    isSelectedFilter?: (path: string) => boolean
    class?: ClassValue
    customIcon?: Snippet<[{ size: number; isSelected?: boolean }]>
    children?: Snippet
  }

  let {
    label,
    icon,
    href,
    adaptive = true,
    isSelectedFilter = (path) => href != undefined && path == href,
    class: clazz = '',
    customIcon,
    children,
    ...rest
  }: Props = $props()

  let isSelected = $derived(isSelectedFilter(page.url.pathname))
</script>

<Button
  {...rest}
  color="none"
  rounding="none"
  class={[
    'navigation-item navigation-link size-10 md:h-9',
    adaptive && 'md:w-auto md:px-3',
    clazz,
  ]}
  weight="none"
  shadow="none"
  size="custom"
  {href}
  title={label}
  aria-current={isSelected ? 'page' : undefined}
>
  {#snippet prefix()}
    <div class="nav-icon grid place-items-center size-9 md:size-auto">
      {#if customIcon}
        {@render customIcon?.({ size: 16, isSelected })}
      {:else if icon}
        <div class="hidden md:block">
          <Icon src={icon} size="16" />
        </div>
        <div class="block md:hidden">
          <Icon src={icon} size="20" />
        </div>
      {/if}
    </div>
  {/snippet}
  <span class="hidden {adaptive ? 'md:block' : ''}">
    {label}
  </span>
  {@render children?.()}
</Button>

<style>
  @reference '../../../app.css';

  :global {
    .nav-btn-primary {
      @variant md {
        @apply h-8 rounded-md px-2.5 text-xs font-bold whitespace-nowrap bg-primary-100 hover:brightness-90 dark:hover:brightness-110;
        color: var(--color-create-ink, var(--color-primary-900));

        .nav-icon svg {
          @apply size-3.5;
        }

        &::before {
          display: none;
        }
      }
    }

    .nav-btn-primary .nav-icon {
      @variant max-md {
        background: var(
          --color-button,
          radial-gradient(
            circle at 20% 0%,
            var(--color-primary-800),
            var(--color-primary-900)
          )
        );
        color: var(--color-slate-50);
        border-radius: var(--radius-xl);
        background-size: 110% 110% !important;

        @variant hover {
          filter: brightness(120%);
          @variant dark {
            filter: brightness(90%);
          }
        }

        @variant dark {
          background: var(
            --color-button,
            radial-gradient(
              circle at bottom right,
              var(--color-primary-200),
              var(--color-primary-100)
            )
          );
          color: var(--color-zinc-900);
        }
      }
    }
  }
</style>
