<script lang="ts">
  interface Props {
    siteKey: string
    onToken: (token: string) => void
    onExpire?: () => void
  }

  // eslint-disable-next-line svelte/no-unused-props -- RED compile stub; GREEN wires onToken/onExpire
  let props: Props = $props()

  export function reset(): void {}
</script>

<div data-turnstile data-sitekey={props.siteKey}></div>
