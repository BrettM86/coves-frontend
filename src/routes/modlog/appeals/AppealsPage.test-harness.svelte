<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import AppealsPage from './+page.svelte'

  type AppealsPageData = ComponentProps<typeof AppealsPage>['data']

  let {
    initial,
    controls,
  }: {
    initial: AppealsPageData
    /** Receives a setter that swaps the page data, as a rerun load does. */
    controls: { setData?: (data: AppealsPageData) => void }
  } = $props()

  // svelte-ignore state_referenced_locally
  let data = $state.raw(initial)
  // svelte-ignore state_referenced_locally
  controls.setData = (next) => (data = next)
</script>

<AppealsPage {data} />
