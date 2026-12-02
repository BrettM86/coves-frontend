// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */
    require_.resolve('svelte/package.json').replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))

const SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface RenderOptions {
  sitekey: string
  callback?: (token: string) => void
  'expired-callback'?: () => void
  'error-callback'?: () => void
}

function fakeTurnstile() {
  return {
    render: vi.fn<(element: HTMLElement, options: RenderOptions) => string>(
      () => 'widget-1',
    ),
    reset: vi.fn<(id: string) => void>(),
    remove: vi.fn<(id: string) => void>(),
  }
}

type Exports = { reset: () => void }

let target: HTMLDivElement
let mounted: Exports | undefined
let svelte: typeof import('svelte')

beforeEach(async () => {
  svelte = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await svelte.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  document.querySelectorAll('script').forEach((script) => script.remove())
  vi.unstubAllGlobals()
})

async function mountTurnstile(props: {
  siteKey?: string
  onToken?: (token: string) => void
  onExpire?: () => void
  onError?: () => void
}): Promise<Exports> {
  const Turnstile = (await import('./Turnstile.svelte')).default
  const instance = svelte.mount(Turnstile, {
    target,
    intro: false,
    props: {
      siteKey: props.siteKey ?? '1x00000000000000000000AA',
      onToken: props.onToken ?? (() => {}),
      onExpire: props.onExpire,
      onError: props.onError,
    },
  }) as Exports
  mounted = instance
  svelte.flushSync()
  return instance
}

describe('Turnstile with the Cloudflare API already loaded', () => {
  it('renders one widget with the site key into its own element', async () => {
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)

    await mountTurnstile({})

    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(1))
    const [element, options] = turnstile.render.mock.calls[0]
    expect(target.contains(element)).toBe(true)
    expect(options.sitekey).toBe('1x00000000000000000000AA')
  })

  it('hands the solved token to onToken and expiry to onExpire', async () => {
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)
    const onToken = vi.fn<(token: string) => void>()
    const onExpire = vi.fn<() => void>()

    await mountTurnstile({ onToken, onExpire })
    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalled())
    const [, options] = turnstile.render.mock.calls[0]
    options.callback?.('token-abc')
    options['expired-callback']?.()

    expect(onToken).toHaveBeenCalledWith('token-abc')
    expect(onExpire).toHaveBeenCalled()
  })

  it('resets its widget through the exported reset()', async () => {
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)

    const instance = await mountTurnstile({})
    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalled())
    instance.reset()

    expect(turnstile.reset).toHaveBeenCalledWith('widget-1')
  })

  it('removes its widget on unmount', async () => {
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)

    const instance = await mountTurnstile({})
    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalled())
    await svelte.unmount(instance, { outro: false })
    mounted = undefined

    expect(turnstile.remove).toHaveBeenCalledWith('widget-1')
  })
})

it('loads the Cloudflare script in explicit-render mode when the API is absent', async () => {
  await mountTurnstile({})

  await vi.waitFor(() =>
    expect(
      document.querySelector(`script[src="${SCRIPT_SRC}"]`),
    ).not.toBeNull(),
  )
})

function turnstileScripts(): HTMLScriptElement[] {
  return [
    ...document.querySelectorAll<HTMLScriptElement>(
      `script[src="${SCRIPT_SRC}"]`,
    ),
  ]
}

describe('Turnstile failures call onError', () => {
  it('when the Cloudflare script fails to load, and removes the failed script', async () => {
    const onError = vi.fn<() => void>()

    await mountTurnstile({ onError })
    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    const [failed] = turnstileScripts()
    failed.dispatchEvent(new Event('error'))

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(failed.isConnected).toBe(false)
    expect(turnstileScripts()).toEqual([])
  })

  it('a mount after a failed load appends a fresh script', async () => {
    const instance = await mountTurnstile({})
    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    const [failed] = turnstileScripts()
    failed.dispatchEvent(new Event('error'))
    await vi.waitFor(() => expect(failed.isConnected).toBe(false))
    await svelte.unmount(instance, { outro: false })
    mounted = undefined

    await mountTurnstile({})

    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    expect(turnstileScripts()[0]).not.toBe(failed)
  })

  it('when the script loads without window.turnstile', async () => {
    const onError = vi.fn<() => void>()

    await mountTurnstile({ onError })
    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    turnstileScripts()[0].dispatchEvent(new Event('load'))

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
  })

  it('when render throws', async () => {
    const turnstile = fakeTurnstile()
    turnstile.render.mockImplementation(() => {
      throw new Error('invalid sitekey')
    })
    vi.stubGlobal('turnstile', turnstile)
    const onError = vi.fn<() => void>()

    await mountTurnstile({ onError })

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
  })

  it("when Cloudflare calls the widget's error-callback", async () => {
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)
    const onError = vi.fn<() => void>()

    await mountTurnstile({ onError })
    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalled())
    const [, options] = turnstile.render.mock.calls[0]
    expect(onError).not.toHaveBeenCalled()
    options['error-callback']?.()

    expect(onError).toHaveBeenCalledOnce()
  })

  it('when the site key is empty, without rendering', async () => {
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)
    const onError = vi.fn<() => void>()

    await mountTurnstile({ siteKey: '', onError })

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(turnstile.render).not.toHaveBeenCalled()
  })
})

describe('T1 Turnstile script-load path', () => {
  it('T1 renders with the site key once the appended script loads', async () => {
    await mountTurnstile({ siteKey: 'site-key-load' })
    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)
    expect(turnstile.render).not.toHaveBeenCalled()

    turnstileScripts()[0].dispatchEvent(new Event('load'))

    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalledOnce())
    const [element, options] = turnstile.render.mock.calls[0]
    expect(target.contains(element)).toBe(true)
    expect(options.sitekey).toBe('site-key-load')
  })

  it('T1 does not render when unmounted before the script loads', async () => {
    const instance = await mountTurnstile({})
    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    await svelte.unmount(instance, { outro: false })
    mounted = undefined
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)

    turnstileScripts()[0].dispatchEvent(new Event('load'))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(turnstile.render).not.toHaveBeenCalled()
  })

  it('T1 two mounts share one script tag and both render on load', async () => {
    const Turnstile = (await import('./Turnstile.svelte')).default
    await mountTurnstile({})
    const secondTarget = document.createElement('div')
    document.body.appendChild(secondTarget)
    const second = svelte.mount(Turnstile, {
      target: secondTarget,
      intro: false,
      props: { siteKey: '1x00000000000000000000AA', onToken: () => {} },
    })
    svelte.flushSync()
    try {
      await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
      const turnstile = fakeTurnstile()
      vi.stubGlobal('turnstile', turnstile)
      turnstileScripts()[0].dispatchEvent(new Event('load'))

      await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalledTimes(2))
      expect(turnstileScripts()).toHaveLength(1)
    } finally {
      await svelte.unmount(second, { outro: false })
      secondTarget.remove()
    }
  })
})

describe('R3 a script that loads without window.turnstile', () => {
  it('R3 calls onError and removes the script', async () => {
    const onError = vi.fn<() => void>()

    await mountTurnstile({ onError })
    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    const [failed] = turnstileScripts()
    failed.dispatchEvent(new Event('load'))

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    expect(failed.isConnected).toBe(false)
    expect(turnstileScripts()).toEqual([])
  })

  it('R3 a mount after it appends a fresh script that renders once it loads', async () => {
    const onError = vi.fn<() => void>()
    const instance = await mountTurnstile({ onError })
    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    const [failed] = turnstileScripts()
    failed.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
    await svelte.unmount(instance, { outro: false })
    mounted = undefined

    await mountTurnstile({ siteKey: 'site-key-fresh' })

    await vi.waitFor(() => expect(turnstileScripts()).toHaveLength(1))
    const [fresh] = turnstileScripts()
    expect(fresh).not.toBe(failed)
    const turnstile = fakeTurnstile()
    vi.stubGlobal('turnstile', turnstile)
    fresh.dispatchEvent(new Event('load'))

    await vi.waitFor(() => expect(turnstile.render).toHaveBeenCalledOnce())
    expect(turnstile.render.mock.calls[0][1].sitekey).toBe('site-key-fresh')
  })
})
