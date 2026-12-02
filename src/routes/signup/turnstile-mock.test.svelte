<script lang="ts" module>
  let issued = 0

  /** Restart token numbering so each test sees token-1 first. */
  export function resetIssuedTokens(): void {
    issued = 0
  }
</script>

<script lang="ts">
  // Stand-in for $lib/feature/signup/Turnstile.svelte in page tests: a solve
  // button that hands the page the next token, token-1, token-2, ..., plus
  // buttons that fire the widget's onExpire and onError. siteKey is ignored.
  interface Props {
    onToken: (token: string) => void
    onExpire?: () => void
    onError?: () => void
  }

  let { onToken, onExpire, onError }: Props = $props()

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
<button type="button" data-turnstile-mock-expire onclick={() => onExpire?.()}>
  expire
</button>
<button type="button" data-turnstile-mock-error onclick={() => onError?.()}>
  error
</button>
