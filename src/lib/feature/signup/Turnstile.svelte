<script lang="ts" module>
  interface TurnstileRenderOptions {
    sitekey: string
    callback: (token: string) => void
    'expired-callback': () => void
    'error-callback': () => void
  }

  interface TurnstileApi {
    render: (element: HTMLElement, options: TurnstileRenderOptions) => string
    reset: (id: string) => void
    remove: (id: string) => void
  }

  const SCRIPT_SRC =
    'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

  function turnstileApi(): TurnstileApi | undefined {
    return (window as Window & { turnstile?: TurnstileApi }).turnstile
  }

  /**
   * Resolves once Cloudflare's script has defined `window.turnstile`. A script
   * that fails to load, or loads without the API, is removed so a later mount appends a fresh one.
   */
  function loadTurnstile(): Promise<TurnstileApi> {
    const loaded = turnstileApi()
    if (loaded) return Promise.resolve(loaded)
    let script = document.querySelector<HTMLScriptElement>(
      `script[src="${SCRIPT_SRC}"]`,
    )
    if (!script) {
      script = document.createElement('script')
      script.src = SCRIPT_SRC
      script.async = true
      document.head.appendChild(script)
    }
    const element = script
    return new Promise((resolve, reject) => {
      element.addEventListener('load', () => {
        const api = turnstileApi()
        if (api) {
          resolve(api)
          return
        }
        element.remove()
        reject(new Error('Turnstile script loaded without its API'))
      })
      element.addEventListener('error', () => {
        element.remove()
        reject(new Error('Turnstile script failed to load'))
      })
    })
  }
</script>

<script lang="ts">
  import { onMount } from 'svelte'

  interface Props {
    siteKey: string
    onToken: (token: string) => void
    onExpire?: () => void
    /** The widget cannot run: blocked script, bad site key or a Cloudflare error. */
    onError?: () => void
  }

  let { siteKey, onToken, onExpire, onError }: Props = $props()

  let container: HTMLDivElement
  let api: TurnstileApi | undefined
  let widgetId: string | undefined

  export function reset(): void {
    if (api && widgetId !== undefined) api.reset(widgetId)
  }

  onMount(() => {
    let destroyed = false
    if (siteKey === '') {
      onError?.()
      return
    }
    loadTurnstile()
      .then((loaded) => {
        if (destroyed) return
        api = loaded
        widgetId = loaded.render(container, {
          sitekey: siteKey,
          callback: (token) => onToken(token),
          'expired-callback': () => onExpire?.(),
          'error-callback': () => onError?.(),
        })
      })
      .catch(() => {
        // Blocked script, missing API or a refused render: no widget renders
        // and onToken never fires, so the page says the check cannot load.
        if (!destroyed) onError?.()
      })
    return () => {
      destroyed = true
      if (api && widgetId !== undefined) api.remove(widgetId)
    }
  })
</script>

<div bind:this={container} data-turnstile></div>
