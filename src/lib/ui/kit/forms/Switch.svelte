<script lang="ts">
  interface Props {
    checked?: boolean
    labelClass?: string
    class?: string
    children?: import('svelte').Snippet
    description?: import('svelte').Snippet
  }

  let {
    checked = $bindable(),
    labelClass = '',
    class: clazz = '',
    children,
    description,
  }: Props = $props()
</script>

<label
  class="font-normal cursor-pointer flex flex-row items-center gap-4 group {clazz}"
>
  <div
    class="w-11 h-6 rounded-full relative z-[inherit] cursor-pointer flex flex-row transition-colors shadow-xs
{checked
      ? 'bg-primary-900 dark:bg-primary-100'
      : 'bg-recessed inset-ring inset-ring-input-border'}
 p-0.5 shrink-0"
  >
    <input
      bind:checked
      type="checkbox"
      class="peer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-900 dark:focus-visible:outline-primary-100 appearance-none absolute top-0 left-0 w-full h-full cursor-pointer z-10"
    />
    <div
      class="box-border w-5 h-full bg-white dark:peer-checked:bg-black rounded-full shadow-xs
		motion-safe:group-active:w-5.5 motion-safe:transition-transform peer-checked:translate-x-5 motion-safe:peer-checked:group-active:translate-x-4.5
		peer-checked:rtl:-translate-x-5 motion-safe:peer-checked:group-active:rtl:-translate-x-4"
    ></div>
  </div>
  <div class="flex flex-col {labelClass}">
    {@render children?.()}
    {#if description}
      <span class="font-normal text-sm text-muted">
        {@render description?.()}
      </span>
    {/if}
  </div>
</label>
