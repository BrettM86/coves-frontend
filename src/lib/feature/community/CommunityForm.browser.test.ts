// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { XrpcError } from '$lib/api/coves/xrpc'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({
  env: {
    PUBLIC_INSTANCE_URL: 'http://127.0.0.1:8080',
    PUBLIC_INSTANCE_DOMAIN: 'coves.example.test',
  },
}))
vi.mock('$app/state', () => ({
  page: {
    url: new URL('http://localhost/create/community'),
    route: { id: '/create/community' },
    params: {},
    data: {},
    state: {},
  },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
  replaceState: vi.fn(),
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
vi.mock('svelte/reactivity', () =>
  svelteClientEntry('src/reactivity/index-client.js'),
)
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  slide: () => ({ duration: 0 }),
  fly: () => ({ duration: 0 }),
}))

const createCommunity = vi.hoisted(() => vi.fn())
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({ createCommunity }),
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
const profile = vi.hoisted(() => ({
  current: { jwt: 'fixture-session' as string | undefined },
  sessionExpired: false,
}))
vi.mock('$lib/app/state/auth.svelte', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/app/state/auth.svelte')>()),
  profile,
}))

let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
let client: typeof import('svelte')

beforeEach(async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  createCommunity.mockReset()
  toast.mockReset()
  profile.current = { jwt: 'fixture-session' }
  profile.sessionExpired = false
  const { goto } = await import('$app/navigation')
  vi.mocked(goto).mockReset()
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.unstubAllGlobals()
})

async function mountForm() {
  const CommunityForm = (await import('./CommunityForm.svelte')).default
  mounted = client.mount(CommunityForm, { target, intro: false })
  client.flushSync()
}

/** The input whose <label> reads exactly `text`, or null. */
function inputLabelled(text: string): HTMLInputElement | null {
  const label = [...target.querySelectorAll('form label')].find(
    (element) => element.textContent?.trim() === text,
  )
  const id = label?.getAttribute('for')
  return id ? target.querySelector<HTMLInputElement>(`input[id="${id}"]`) : null
}

function nameInput(): HTMLInputElement {
  const input = inputLabelled('Name')
  if (!input) throw new Error('Missing community name input')
  return input
}

function displayNameInput(): HTMLInputElement {
  const input = inputLabelled('Display name')
  if (!input) throw new Error('Missing community display name input')
  return input
}

function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
}

function fill(name: string, displayName: string, description: string) {
  type(nameInput(), name)
  type(displayNameInput(), displayName)
  const textarea = target.querySelector<HTMLTextAreaElement>('form textarea')
  if (!textarea) throw new Error('Missing community description')
  type(textarea, description)
}

/** Text tied to the name field: its described-by targets and its container. */
function nameFieldText(): string {
  const input = nameInput()
  const describedBy = (input.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
  return [
    ...describedBy,
    input.parentElement?.parentElement?.textContent ?? '',
  ].join('\n')
}

async function settle() {
  await client.tick()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function submitButton(): HTMLButtonElement {
  const button = target.querySelector<HTMLButtonElement>(
    'form button[type="submit"]',
  )
  if (!button) throw new Error('Missing submit button')
  return button
}

const createdOrchids = {
  uri: 'at://did:plc:orchids/social.coves.community.profile/self',
  cid: 'bafyorchids',
  did: 'did:plc:orchids',
  handle: 'c-orchids.example.test',
}

function submit() {
  const form = target.querySelector('form')
  if (!form) throw new Error('Missing form')
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

describe('CommunityForm', () => {
  it('limits the name to 16 characters and refuses to submit a longer one', async () => {
    await mountForm()
    expect(nameInput().getAttribute('maxlength')).toBe('16')

    type(nameInput(), 'abcdefghijklmnopq')
    expect(target.textContent).toContain(
      'Community names can be at most 16 characters.',
    )
    submit()
    await settle()
    expect(createCommunity).not.toHaveBeenCalled()
  })

  it('explains the name rules and previews the name on the configured community domain', async () => {
    await mountForm()
    expect(target.textContent).toContain(
      "Lowercase letters, numbers and hyphens. Can't be changed later.",
    )
    expect(target.textContent).not.toContain('!@coves.example.test')

    type(nameInput(), 'orchids')
    expect(target.textContent).toContain('!orchids@coves.example.test')
  })

  it('limits the display name to 128 characters', async () => {
    await mountForm()
    expect(displayNameInput().getAttribute('maxlength')).toBe('128')
  })

  it('refuses to submit a description longer than 1000 characters', async () => {
    await mountForm()
    fill('orchids', 'Orchid Growers', 'a'.repeat(1001))
    submit()
    await settle()
    expect(target.textContent).toContain(
      'Descriptions can be at most 1000 characters.',
    )
    expect(createCommunity).not.toHaveBeenCalled()
  })

  it('labels the submit button "Create community"', async () => {
    await mountForm()
    expect(
      target.querySelector('form button[type="submit"]')?.textContent?.trim(),
    ).toBe('Create community')
  })

  it('creates the community, says so, and opens it', async () => {
    const { goto } = await import('$app/navigation')
    createCommunity.mockResolvedValue({
      uri: 'at://did:plc:orchids/social.coves.community.profile/self',
      cid: 'bafyorchids',
      did: 'did:plc:orchids',
      handle: 'c-orchids.example.test',
    })
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(goto).toHaveBeenCalledWith('/c/orchids.example.test'),
    )
    expect(createCommunity).toHaveBeenCalledWith({
      name: 'orchids',
      displayName: 'Orchid Growers',
      description: 'Orchid growers.',
      visibility: 'public',
    })
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        content: 'Your community was created.',
        type: 'success',
      }),
    )
  })

  it('replaces the form with the restriction when the backend refuses creation', async () => {
    createCommunity.mockRejectedValue(
      new XrpcError(
        403,
        'CommunityCreationRestricted',
        'community creation is restricted',
        undefined,
        'social.coves.community.create',
      ),
    )
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(target.textContent).toContain(
        'Community creation is limited to instance admins right now.',
      ),
    )
    expect(inputLabelled('Name')).toBeNull()
  })

  it('shows a taken name on the name field', async () => {
    createCommunity.mockRejectedValue(
      new XrpcError(
        409,
        'NameTaken',
        'name taken',
        undefined,
        'social.coves.community.create',
      ),
    )
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(nameFieldText()).toContain('That name is already taken.'),
    )
  })

  it('sends one request when submitted again while creating', async () => {
    let resolveCreate: (value: typeof createdOrchids) => void = () => {}
    createCommunity.mockReturnValue(
      new Promise((resolve) => {
        resolveCreate = resolve
      }),
    )
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()
    await settle()
    submit()
    await settle()
    resolveCreate(createdOrchids)
    await settle()

    expect(createCommunity).toHaveBeenCalledTimes(1)
  })

  it('marks the submitted name as taken, not a name edited while creating', async () => {
    let rejectCreate: (error: unknown) => void = () => {}
    createCommunity.mockReturnValue(
      new Promise((_, reject) => {
        rejectCreate = reject
      }),
    )
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()
    await settle()
    type(nameInput(), 'orchid')
    rejectCreate(
      new XrpcError(
        409,
        'NameTaken',
        'name taken',
        undefined,
        'social.coves.community.create',
      ),
    )
    await vi.waitFor(() => expect(submitButton().disabled).toBe(false))

    expect(nameFieldText()).not.toContain('That name is already taken.')
    type(nameInput(), 'orchids')
    expect(nameFieldText()).toContain('That name is already taken.')
  })

  it('shows no error toast when the session expired during the request', async () => {
    createCommunity.mockImplementation(async () => {
      profile.sessionExpired = true
      throw new XrpcError(
        401,
        'AuthRequired',
        'expired',
        undefined,
        'social.coves.community.create',
      )
    })
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()
    await vi.waitFor(() => expect(createCommunity).toHaveBeenCalled())
    await vi.waitFor(() => expect(submitButton().disabled).toBe(false))

    expect(toast).not.toHaveBeenCalled()
  })

  it.each([
    {
      case: 'display name',
      displayName: '   ',
      description: 'Orchid growers.',
      message: 'Enter a display name.',
    },
    {
      case: 'description',
      displayName: 'Orchid Growers',
      description: '   ',
      message: 'Enter a description.',
    },
  ])(
    'refuses to submit a whitespace-only $case and says why',
    async ({ displayName, description, message }) => {
      await mountForm()
      fill('orchids', displayName, description)
      submit()
      await settle()
      expect(target.textContent).toContain(message)
      expect(createCommunity).not.toHaveBeenCalled()
    },
  )

  it('stays busy while it opens the new community', async () => {
    const { goto } = await import('$app/navigation')
    vi.mocked(goto).mockReturnValue(new Promise(() => {}))
    createCommunity.mockResolvedValue(createdOrchids)
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()
    await vi.waitFor(() =>
      expect(goto).toHaveBeenCalledWith('/c/orchids.example.test'),
    )
    await settle()

    submit()
    await settle()
    expect(createCommunity).toHaveBeenCalledTimes(1)
    expect(submitButton().disabled).toBe(true)
  })

  it('shows a refusal in a toast and keeps the form', async () => {
    createCommunity.mockRejectedValue(
      new XrpcError(
        400,
        'TooManyCommunities',
        'too many communities',
        undefined,
        'social.coves.community.create',
      ),
    )
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          content: "You've reached the limit on communities you can create.",
          type: 'error',
        }),
      ),
    )
    expect(nameInput().value).toBe('orchids')
  })

  it('shows an error toast for an auth refusal while the session is still current', async () => {
    createCommunity.mockRejectedValue(
      new XrpcError(
        401,
        'AuthRequired',
        'auth required',
        undefined,
        'social.coves.community.create',
      ),
    )
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'error' }),
      ),
    )
  })

  it.each([
    { case: 'no session', sessionExpired: false },
    { case: 'an expired session', sessionExpired: true },
  ])(
    'tells a viewer with $case to sign in instead of sending',
    async ({ sessionExpired }) => {
      profile.current = { jwt: undefined }
      profile.sessionExpired = sessionExpired
      await mountForm()
      fill('orchids', 'Orchid Growers', 'Orchid growers.')
      submit()
      await settle()

      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          content: 'Your session has expired. Please sign in again.',
          type: 'error',
        }),
      )
      expect(createCommunity).not.toHaveBeenCalled()
    },
  )

  it('sends the chosen visibility', async () => {
    createCommunity.mockResolvedValue(createdOrchids)
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    const select = target.querySelector<HTMLSelectElement>('form select')
    if (!select) throw new Error('Missing visibility select')
    select.value = 'private'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    client.flushSync()
    submit()

    await vi.waitFor(() =>
      expect(createCommunity).toHaveBeenCalledWith({
        name: 'orchids',
        displayName: 'Orchid Growers',
        description: 'Orchid growers.',
        visibility: 'private',
      }),
    )
  })

  it('moves focus to the name field when the name is taken', async () => {
    createCommunity.mockRejectedValue(
      new XrpcError(
        409,
        'NameTaken',
        'name taken',
        undefined,
        'social.coves.community.create',
      ),
    )
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(nameFieldText()).toContain('That name is already taken.'),
    )
    await vi.waitFor(() => expect(document.activeElement).toBe(nameInput()))
  })

  it.each([
    { name: 'c-gaming', message: 'Names can\'t start with "c-".' },
    {
      name: 'a.b',
      message:
        'Use only lowercase letters, numbers and hyphens, starting and ending with a letter or number.',
    },
  ])('explains why "$name" is not a valid name', async ({ name, message }) => {
    await mountForm()
    type(nameInput(), name)
    expect(nameFieldText()).toContain(message)
  })

  it('does not ask for a name before the viewer types one', async () => {
    await mountForm()
    expect(target.textContent).not.toContain('Enter a community name.')
  })

  it('submits the display name and description trimmed', async () => {
    createCommunity.mockResolvedValue(createdOrchids)
    await mountForm()
    fill('orchids', '  Orchid Growers  ', '\n Orchid growers. \n')
    submit()

    await vi.waitFor(() =>
      expect(createCommunity).toHaveBeenCalledWith({
        name: 'orchids',
        displayName: 'Orchid Growers',
        description: 'Orchid growers.',
        visibility: 'public',
      }),
    )
  })
})
