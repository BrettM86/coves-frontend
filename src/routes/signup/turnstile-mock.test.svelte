<script lang="ts" module>
  let issued = 0

  /** Restart token numbering so each test sees token-1 first. */
  export function resetIssuedTokens(): void {
    issued = 0
  }
</script>

<script lang="ts">
  // Stand-in for $lib/feature/signup/Turnstile.svelte in page tests: a button
  // that hands the page the next token, token-1, token-2, ...
  // Only onToken is used; the page's siteKey and onExpire are ignored.
  interface Props {
    onToken: (token: string) => void
  }

  let { onToken }: Props = $props()

  export function reset(): void {}
</script>

<button
  type="button"
  data-turnstile-mock
  onclick={() => {
    issued += 1
    onToken(`token-${issued}`)
  }}
>
  solve
</button>
