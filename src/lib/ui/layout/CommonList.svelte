<script lang="ts" generics="T">
  import type { Snippet } from 'svelte'
  import type { ClassValue } from 'svelte/elements'
  const sizeDelay: Record<'lg' | 'md' | 'sm' | 'xs', number> = {
    lg: 120,
    md: 80,
    sm: 40,
    xs: 0,
  }

  interface Props {
    items?: T[]
    item?: Snippet<[T, number]>
    children?: Snippet
    animate?: boolean
    size?: 'lg' | 'md' | 'sm' | 'xs'
    class?: ClassValue
    selected?: (item: T) => boolean
  }

  let {
    items,
    item: itemSnippet,
    children,
    animate = true,
    size = 'sm',
    class: clazz,
    selected,
  }: Props = $props()
</script>

<ul>
  {#if items}
    {#each items as item, index (item)}
      <li
        class={[
          'group/li',
          animate && 'animate',
          size == 'xs' && 'xs',
          selected?.(item) && 'selected',
          clazz,
        ]}
        style="--i: {Math.min(index * sizeDelay[size], 120)}ms;"
      >
        {@render itemSnippet?.(item, index)}
      </li>
    {/each}
  {/if}
  {@render children?.()}
</ul>

<style>
  @reference '../../../app.css';
  ul {
    :global {
      :where(& > :not(:last-child)) {
        margin-block-start: calc(calc(var(--spacing) * 1));
        margin-block-end: calc(calc(var(--spacing) * 1));
      }
    }
  }
  ul > :global(li) {
    transition: background-color 0.1s;
    background-color: var(--color-inset-surface);
    container-type: inline-size;
    border: 1px solid var(--color-inset-border);

    border-radius: var(--radius-lg) var(--radius-lg);

    &:first-child {
      border-top-left-radius: var(--radius-2xl);
      border-top-right-radius: var(--radius-2xl);
    }
    &:last-child {
      border-bottom-left-radius: var(--radius-2xl);
      border-bottom-right-radius: var(--radius-2xl);
    }

    &:hover {
      background-color: var(--color-inset-hover);
    }
  }

  ul > :global(li:not(.xs) > *) {
    padding-block: calc(var(--spacing) * 3);
    padding-inline: calc(var(--spacing) * 3.5);

    @media screen and (min-width: 40rem) {
      padding-block: calc(var(--spacing) * 3);
      padding-inline: calc(var(--spacing) * 4);
    }
  }

  ul > :global(li.xs > *) {
    padding-block: calc(var(--spacing) * 0.5);
    padding-block: calc(var(--spacing) * 1);
  }

  ul > :global(li.selected) {
    background-color: var(--color-nav-selected);
  }

  @keyframes pop-in {
    from {
      transform: translateY(4px);
      opacity: 0;
    }
    to {
      transform: translateY(0px);
      opacity: 1;
    }
  }

  .animate {
    --delay: var(--i, 0ms);
  }

  @media (prefers-reduced-motion: no-preference) {
    .animate {
      animation: pop-in 180ms var(--ease-cubic) backwards;
      animation-delay: var(--delay, 0ms);
    }
  }
</style>
