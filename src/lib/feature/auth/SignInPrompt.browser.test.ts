// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', () => import('./fixtures/page-state.svelte'))
vi.mock('$app/navigation', async () => {
  const { page } = await import('./fixtures/page-state.svelte')
  return {
    goto: vi.fn(),
    pushState: (_url: string, next: typeof page.state) =>
      Object.assign(page.state, next),
    replaceState: (_url: string, next: typeof page.state) =>
      Object.assign(page.state, next),
  }
})
vi.mock('$lib/app/state/i18n', () => {
  const translate = (key: string) => key
  return {
    t: {
      get: translate,
      subscribe: (run: (translator: typeof translate) => void) => {
        run(translate)
        return () => {}
      },
    },
    locale: {
      set: () => {},
      subscribe: (run: (locale: string) => void) => {
        run('en')
        return () => {}
      },
    },
  }
})
const svelteClientEntry = async (subpath: string): Promise<unknown> => {
  const { createRequire } = await import('node:module')
  const require_ = createRequire(import.meta.url)
  return await import(
    /* @vite-ignore */ require_
      .resolve('svelte/package.json')
      .replace('package.json', subpath)
  )
}
vi.mock('svelte', () => svelteClientEntry('src/index-client.js'))
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fade: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

let client: typeof import('svelte')
let page: (typeof import('./fixtures/page-state.svelte'))['page']
let signInPrompt: (typeof import('./sign-in-prompt.svelte'))['signInPrompt']
let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  vi.spyOn(window.history, 'back').mockImplementation(() => {})
  client = await import('svelte')
  page = (await import('./fixtures/page-state.svelte')).page
  page.url = new URL('http://localhost/')
  page.state = {}
  signInPrompt = (await import('./sign-in-prompt.svelte')).signInPrompt
  signInPrompt.open = false
  const SignInPrompt = (await import('./SignInPrompt.svelte')).default
  target = document.createElement('div')
  document.body.appendChild(target)
  mounted = client.mount(SignInPrompt, { target, intro: false })
  client.flushSync()
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.restoreAllMocks()
})

const dialogs = () => [...document.querySelectorAll('[role="dialog"]')]

function openDialog(): Element {
  signInPrompt.open = true
  client.flushSync()
  const found = dialogs()
  expect(found, 'one sign-in dialog').toHaveLength(1)
  return found[0]
}

describe('SignInPrompt', () => {
  it('renders nothing while closed', () => {
    expect(dialogs()).toHaveLength(0)
  })

  it('opens a dialog whose only link signs in and returns to the current page', () => {
    page.url = new URL('http://localhost/c/gardening.test/post/author.test/3k')
    client.flushSync()

    const dialog = openDialog()
    const links = [...dialog.querySelectorAll('a')]

    // Sign in is the only way out of the prompt: there is no create-account link.
    expect(links).toHaveLength(1)
    expect(links[0].textContent?.trim()).toBe('signInPrompt.signIn')
    expect(links[0].getAttribute('href')).toBe(
      '/login?redirect=%2Fc%2Fgardening.test%2Fpost%2Fauthor.test%2F3k',
    )
  })

  it('points the sign-in link at the page the reader navigated to after mount', () => {
    const link = openDialog().querySelector('a')
    expect(link?.getAttribute('href')).toBe('/login?redirect=%2F')

    page.url = new URL('http://localhost/profile/alice.test?tab=posts#p1')
    client.flushSync()

    expect(link?.getAttribute('href')).toBe(
      '/login?redirect=%2Fprofile%2Falice.test%3Ftab%3Dposts%23p1',
    )
  })

  it('closes and clears the shared state when dismissed', () => {
    const dialog = openDialog()
    const close = dialog.querySelector<HTMLButtonElement>('button[aria-label]')
    if (!close) throw new Error('Missing close control')

    close.click()
    client.flushSync()

    expect(signInPrompt.open).toBe(false)
    expect(dialogs()).toHaveLength(0)
  })

  it('stacks above a dialog that opened before it', async () => {
    const { modal, shownModal } = await import('$lib/ui/kit/modal/modal')
    const { requireSignIn } = await import('./sign-in-prompt.svelte')
    const ModalContainer = (
      await import('$lib/ui/kit/modal/ModalContainer.svelte')
    ).default
    const containerTarget = document.createElement('div')
    document.body.appendChild(containerTarget)
    const container = client.mount(ModalContainer, {
      target: containerTarget,
      intro: false,
    })
    try {
      modal({ title: 'Community info' })
      client.flushSync()
      expect(
        dialogs().map((dialog) => dialog.getAttribute('aria-label')),
        'precondition: the other dialog is open',
      ).toEqual(['Community info'])

      expect(requireSignIn()).toBe(false)
      client.flushSync()

      // Both dialogs share one z-index, so the later node paints on top.
      expect(
        dialogs().map((dialog) => dialog.getAttribute('aria-label')),
      ).toEqual(['Community info', 'signInPrompt.title'])
    } finally {
      shownModal.set(undefined)
      await client.unmount(container, { outro: false })
      containerTarget.remove()
    }
  })
})
