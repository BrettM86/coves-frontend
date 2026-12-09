// @vitest-environment jsdom
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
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
const getCommunity = vi.hoisted(() => vi.fn())
const checkHandleAvailability = vi.hoisted(() => vi.fn())
const getCreationAllowance = vi.hoisted(() => vi.fn())
vi.mock('$lib/api/client.svelte', () => ({
  coves: () => ({
    createCommunity,
    getCommunity,
    getCreationAllowance,
    checkHandleAvailability,
  }),
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock('$lib/ui/kit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('$lib/ui/kit')>()),
  toast,
}))
type ProfileFixture =
  { type?: 'authenticated'; jwt: string | undefined; did?: string } | undefined
/**
 * `current` reads from a SvelteMap once the module mock is built, so a
 * component effect re-runs when a test signs the viewer in after mount.
 */
const profile = vi.hoisted(() => {
  let values = new Map<string, ProfileFixture>([
    [
      'current',
      { type: 'authenticated', jwt: 'authenticated', did: 'did:plc:viewera' },
    ],
  ])
  return {
    get current(): ProfileFixture {
      return values.get('current')
    },
    set current(value: ProfileFixture) {
      values.set('current', value)
    },
    sessionExpired: false,
    useReactiveStore(store: Map<string, ProfileFixture>) {
      store.set('current', values.get('current'))
      values = store
    },
  }
})
vi.mock('$lib/app/state/auth.svelte', async (importOriginal) => {
  const { SvelteMap } = await import('svelte/reactivity')
  profile.useReactiveStore(new SvelteMap<string, ProfileFixture>())
  return {
    ...(await importOriginal<typeof import('$lib/app/state/auth.svelte')>()),
    profile,
  }
})

const originalTimeZone = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'UTC'
})
afterAll(() => {
  if (originalTimeZone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimeZone
})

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
  getCommunity.mockReset()
  getCommunity.mockRejectedValue(
    new XrpcError(
      404,
      'CommunityNotFound',
      'community not found',
      undefined,
      'social.coves.community.get',
    ),
  )
  checkHandleAvailability.mockReset()
  checkHandleAvailability.mockResolvedValue({ available: true })
  getCreationAllowance.mockReset()
  getCreationAllowance.mockResolvedValue({ canCreate: true })
  toast.mockReset()
  profile.current = viewerA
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

/** Two signed-in accounts: the real auth state shares one `jwt` constant. */
const viewerA = {
  type: 'authenticated',
  jwt: 'authenticated',
  did: 'did:plc:viewera',
} as const
const viewerB = {
  type: 'authenticated',
  jwt: 'authenticated',
  did: 'did:plc:viewerb',
} as const

const createdOrchids = {
  uri: 'at://did:plc:orchids/social.coves.community.profile/self',
  cid: 'bafyorchids',
  did: 'did:plc:orchids',
  handle: 'c-orchids.example.test',
}

/** The form's text with every run of whitespace (ICU emits U+202F) as one space. */
function pageText(): string {
  return (target.textContent ?? '').replace(/\s+/g, ' ')
}

/** The limit notice's text, whitespace-normalised; empty when it is absent. */
function limitNoticeText(): string {
  const notice = [...target.querySelectorAll('[role="status"]')].find(
    (element) => element.textContent?.includes('reached the limit'),
  )
  return (notice?.textContent ?? '').replace(/\s+/g, ' ')
}

const limitReachedFull = {
  canCreate: true,
  limit: 4,
  remaining: 0,
  nextAvailableAt: '2026-12-13T15:30:00Z',
}

function submit() {
  const form = target.querySelector('form')
  if (!form) throw new Error('Missing form')
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}

describe('CommunityForm', () => {
  it('limits the name to 24 characters and refuses to submit a longer one', async () => {
    await mountForm()
    expect(nameInput().getAttribute('maxlength')).toBe('24')

    type(nameInput(), 'abcdefghijklmnopqrstuvwxy')
    expect(target.textContent).toContain(
      'Community names can be at most 24 characters.',
    )
    submit()
    await settle()
    expect(createCommunity).not.toHaveBeenCalled()
  })

  it('refuses to submit a name shorter than 3 characters', async () => {
    await mountForm()

    type(nameInput(), 'ab')
    expect(target.textContent).toContain(
      'Community names need at least 3 characters.',
    )
    submit()
    await settle()
    expect(createCommunity).not.toHaveBeenCalled()
  })

  it('omits static name help text and previews the name on the configured community domain', async () => {
    await mountForm()
    expect(target.textContent).not.toContain(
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
      expect(nameFieldText()).toContain(
        'That name is already taken by a community or a person.',
      ),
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

    expect(nameFieldText()).not.toContain(
      'That name is already taken by a community or a person.',
    )
    type(nameInput(), 'orchids')
    expect(nameFieldText()).toContain(
      'That name is already taken by a community or a person.',
    )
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
        429,
        'RateLimitExceeded',
        'rate limit exceeded',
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
          content: 'Too many requests. Try again later.',
          type: 'error',
        }),
      ),
    )
    expect(nameInput().value).toBe('orchids')
    await vi.waitFor(() => expect(submitButton().disabled).toBe(false))
    expect(pageText()).not.toContain('reached the limit')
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

  it('omits the visibility selector and defaults visibility to public', async () => {
    createCommunity.mockResolvedValue(createdOrchids)
    await mountForm()
    expect(target.querySelector('form select')).toBeNull()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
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

  it('shows ghost text, keeps @host visible while typing, and omits required asterisks on labels', async () => {
    await mountForm()
    expect(nameInput().getAttribute('placeholder')).toBe('gardening')
    expect(nameInput().parentElement?.textContent).toContain(
      '@coves.example.test',
    )
    type(nameInput(), 'orchids')
    expect(nameInput().parentElement?.textContent).toContain(
      '@coves.example.test',
    )
    for (const label of target.querySelectorAll('form label')) {
      expect(label.className).not.toContain("after:content-['*']")
    }
    expect(nameInput().getAttribute('aria-required')).toBe('true')
    expect(displayNameInput().getAttribute('aria-required')).toBe('true')
    expect(
      target.querySelector('form textarea')?.getAttribute('aria-required'),
    ).toBe('true')
  })

  it('places the submit button directly under the description field', async () => {
    await mountForm()
    const button = submitButton()
    expect(button.className).not.toContain('mt-auto')
    expect(
      button.previousElementSibling?.querySelector('textarea'),
    ).not.toBeNull()
  })

  it('shows a green check when the name is available', async () => {
    vi.useFakeTimers()
    try {
      await mountForm()
      type(nameInput(), 'orchids')
      expect(target.querySelector('[data-name-status]')).toBeNull()

      await vi.advanceTimersByTimeAsync(300)
      client.flushSync()

      expect(getCommunity).toHaveBeenCalledWith({ community: 'orchids' })
      expect(checkHandleAvailability).toHaveBeenCalledWith({
        handle: 'orchids.coves.example.test',
      })
      const indicator = target.querySelector('[data-name-status="available"]')
      expect(indicator).not.toBeNull()
      expect(indicator?.querySelector('svg')).not.toBeNull()
      expect(nameFieldText()).not.toContain(
        'That name is already taken by a community or a person.',
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows a red X and taken message in the same red when the name is taken', async () => {
    vi.useFakeTimers()
    try {
      getCommunity.mockResolvedValue({ did: 'did:plc:orchids' })
      await mountForm()
      fill('orchids', 'Orchid Growers', 'Orchid growers.')

      await vi.advanceTimersByTimeAsync(300)
      client.flushSync()

      const indicator = target.querySelector('[data-name-status="taken"]')
      expect(indicator).not.toBeNull()
      const icon = indicator?.querySelector('svg')
      expect(icon?.getAttribute('class')).toContain('text-red-500')

      const errorMessage = [...target.querySelectorAll('form p')].find((p) =>
        p.textContent?.includes(
          'That name is already taken by a community or a person.',
        ),
      )
      expect(errorMessage?.className).toContain('text-red-500')

      submit()
      expect(createCommunity).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the name as taken when a person holds the handle', async () => {
    vi.useFakeTimers()
    try {
      checkHandleAvailability.mockResolvedValue({
        available: false,
        reason: 'taken',
      })
      await mountForm()
      type(nameInput(), 'orchids')

      await vi.advanceTimersByTimeAsync(300)
      client.flushSync()

      expect(target.querySelector('[data-name-status="available"]')).toBeNull()
      expect(target.querySelector('[data-name-status="taken"]')).not.toBeNull()
      expect(nameFieldText()).toContain(
        'That name is already taken by a community or a person.',
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    [
      'the handle check fails',
      () =>
        checkHandleAvailability.mockRejectedValue(
          new XrpcError(502, 'UpstreamFailure', 'Could not check the handle'),
        ),
    ],
    [
      'the handle breaks the instance rules',
      () =>
        checkHandleAvailability.mockResolvedValue({
          available: false,
          reason: 'invalid',
          message: 'too short',
        }),
    ],
  ])('shows neither check nor X when %s', async (_, arrange) => {
    vi.useFakeTimers()
    try {
      arrange()
      await mountForm()
      type(nameInput(), 'orchids')

      await vi.advanceTimersByTimeAsync(300)
      client.flushSync()

      expect(checkHandleAvailability).toHaveBeenCalled()
      expect(target.querySelector('[data-name-status]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows neither check nor X when availability lookup fails with a server error', async () => {
    vi.useFakeTimers()
    try {
      getCommunity.mockRejectedValue(
        new XrpcError(500, 'InternalServerError', 'boom'),
      )
      await mountForm()
      type(nameInput(), 'orchids')

      await vi.advanceTimersByTimeAsync(300)
      client.flushSync()

      expect(getCommunity).toHaveBeenCalledWith({ community: 'orchids' })
      expect(target.querySelector('[data-name-status]')).toBeNull()
      expect(nameFieldText()).not.toContain(
        'That name is already taken by a community or a person.',
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('skips lookup for invalid names and clears status when edited', async () => {
    vi.useFakeTimers()
    try {
      await mountForm()
      type(nameInput(), 'c-gaming')
      await vi.advanceTimersByTimeAsync(300)
      expect(getCommunity).not.toHaveBeenCalled()

      type(nameInput(), 'orchids')
      await vi.advanceTimersByTimeAsync(300)
      client.flushSync()
      expect(
        target.querySelector('[data-name-status="available"]'),
      ).not.toBeNull()

      type(nameInput(), 'orchid')
      expect(target.querySelector('[data-name-status]')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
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
      expect(nameFieldText()).toContain(
        'That name is already taken by a community or a person.',
      ),
    )
    await vi.waitFor(() => expect(document.activeElement).toBe(nameInput()))
  })

  it.each([
    { name: 'c-gaming', message: 'Names can\'t start with "c-".' },
    {
      name: 'a%b',
      message:
        'Cannot contain "%". Use lowercase letters, numbers and hyphens.',
    },
    {
      name: 'a.b',
      message:
        'Cannot contain ".". Use lowercase letters, numbers and hyphens.',
    },
    {
      name: '-abc',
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

describe('CommunityForm creation allowance', () => {
  it.each([
    { remaining: 3, text: 'You can create 3 more communities this week.' },
    { remaining: 1, text: 'You can create 1 more community this week.' },
  ])(
    'tells a signed-in viewer they can create $remaining more',
    async ({ remaining, text }) => {
      getCreationAllowance.mockResolvedValue({
        canCreate: true,
        limit: 4,
        remaining,
      })
      await mountForm()

      await vi.waitFor(() => expect(pageText()).toContain(text))
      expect(submitButton().disabled).toBe(false)
    },
  )

  it('shows the limit and when the next community frees up, and blocks creating', async () => {
    getCreationAllowance.mockResolvedValue(limitReachedFull)
    await mountForm()

    await vi.waitFor(() =>
      expect(limitNoticeText()).toContain(
        "You've reached the limit of 4 new communities per week.",
      ),
    )
    expect(limitNoticeText()).toContain(
      'You can create another on Dec 13, 2026, 3:30 PM.',
    )
    expect(submitButton().disabled).toBe(true)

    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    expect(nameInput().value).toBe('orchids')
    const form = target.querySelector('form')
    if (!form) throw new Error('Missing form')
    form.requestSubmit()
    await settle()
    expect(createCommunity).not.toHaveBeenCalled()
  })

  it("formats the next available time in the reader's language", async () => {
    const { loadTranslations } = await import('$lib/app/state/i18n')
    await loadTranslations('de')
    try {
      getCreationAllowance.mockResolvedValue(limitReachedFull)
      await mountForm()

      await vi.waitFor(() =>
        expect(limitNoticeText()).toContain('13.12.2026, 15:30'),
      )
    } finally {
      await loadTranslations('en')
    }
  })

  it.each([
    {
      case: 'the allowance has no limit fields',
      arrange: () =>
        getCreationAllowance.mockResolvedValue({ canCreate: true }),
    },
    {
      case: 'the allowance request fails',
      arrange: () =>
        getCreationAllowance.mockRejectedValue(new Error('network down')),
    },
    {
      case: 'the allowance request is still pending',
      arrange: () =>
        getCreationAllowance.mockReturnValue(new Promise(() => {})),
    },
    {
      case: 'the allowance call throws synchronously',
      arrange: () =>
        getCreationAllowance.mockImplementation(() => {
          throw new Error('client unavailable')
        }),
    },
  ])(
    'shows no allowance and creates as usual when $case',
    async ({ arrange }) => {
      arrange()
      createCommunity.mockResolvedValue(createdOrchids)
      await mountForm()
      await settle()

      expect(pageText()).not.toContain('more communit')
      expect(pageText()).not.toContain('reached the limit')
      expect(submitButton().disabled).toBe(false)
      expect(toast).not.toHaveBeenCalled()

      fill('orchids', 'Orchid Growers', 'Orchid growers.')
      submit()
      await vi.waitFor(() =>
        expect(createCommunity).toHaveBeenCalledWith({
          name: 'orchids',
          displayName: 'Orchid Growers',
          description: 'Orchid growers.',
          visibility: 'public',
        }),
      )
    },
  )

  const tooManyCommunities = () =>
    new XrpcError(
      429,
      'TooManyCommunities',
      'too many communities',
      undefined,
      'social.coves.community.create',
    )

  it('shows the refreshed limit notice instead of a toast when the backend refuses at the limit', async () => {
    getCreationAllowance
      .mockResolvedValueOnce({
        canCreate: true,
        limit: 4,
        remaining: 2,
        nextAvailableAt: '2026-12-10T09:00:00Z',
      })
      .mockResolvedValueOnce(limitReachedFull)
    createCommunity.mockRejectedValue(tooManyCommunities())
    await mountForm()
    await vi.waitFor(() =>
      expect(pageText()).toContain(
        'You can create 2 more communities this week.',
      ),
    )
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(limitNoticeText()).toContain(
        'You can create another on Dec 13, 2026, 3:30 PM.',
      ),
    )
    expect(limitNoticeText()).toContain(
      "You've reached the limit of 4 new communities per week.",
    )
    expect(pageText()).not.toContain('Dec 10, 2026')
    expect(getCreationAllowance).toHaveBeenCalledTimes(2)
    expect(toast).not.toHaveBeenCalled()
    expect(nameInput().value).toBe('orchids')
    expect(displayNameInput().value).toBe('Orchid Growers')
    expect(submitButton().disabled).toBe(true)
  })

  it('shows the plain limit notice when refreshing the allowance after a refusal fails', async () => {
    getCreationAllowance
      .mockResolvedValueOnce({
        canCreate: true,
        limit: 4,
        remaining: 2,
        nextAvailableAt: '2026-12-10T09:00:00Z',
      })
      .mockRejectedValueOnce(new Error('network down'))
    createCommunity.mockRejectedValue(tooManyCommunities())
    await mountForm()
    await vi.waitFor(() =>
      expect(pageText()).toContain(
        'You can create 2 more communities this week.',
      ),
    )
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(limitNoticeText()).toContain(
        "You've reached the limit on communities you can create.",
      ),
    )
    await settle()
    expect(pageText()).not.toContain('limit of 4')
    expect(pageText()).not.toContain('You can create another on')
    expect(getCreationAllowance).toHaveBeenCalledTimes(2)
    expect(toast).not.toHaveBeenCalled()
    expect(nameInput().value).toBe('orchids')
    expect(submitButton().disabled).toBe(true)
  })

  it('loads the allowance once the viewer signs in after the form opened', async () => {
    profile.current = undefined
    getCreationAllowance.mockResolvedValue({
      canCreate: true,
      limit: 4,
      remaining: 3,
    })
    await mountForm()
    await settle()
    expect(getCreationAllowance).not.toHaveBeenCalled()
    expect(pageText()).not.toContain('more communities')

    profile.current = viewerA
    client.flushSync()

    await vi.waitFor(() =>
      expect(pageText()).toContain(
        'You can create 3 more communities this week.',
      ),
    )
    expect(getCreationAllowance).toHaveBeenCalledTimes(1)
  })

  const threeLeft = { canCreate: true, limit: 4, remaining: 3 }
  const threeLeftText = 'You can create 3 more communities this week.'

  /** A promise the test settles by hand. */
  function deferred<T>() {
    let resolve: (value: T) => void = () => {}
    let reject: (error: unknown) => void = () => {}
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  it("refetches the allowance and shows the new account's when the viewer switches accounts", async () => {
    getCreationAllowance
      .mockResolvedValueOnce(limitReachedFull)
      .mockResolvedValue(threeLeft)
    await mountForm()
    await vi.waitFor(() =>
      expect(limitNoticeText()).toContain(
        "You've reached the limit of 4 new communities per week.",
      ),
    )
    expect(submitButton().disabled).toBe(true)

    profile.current = viewerB
    client.flushSync()

    await vi.waitFor(() => expect(pageText()).toContain(threeLeftText))
    expect(limitNoticeText()).toBe('')
    expect(submitButton().disabled).toBe(false)
  })

  it.each([
    {
      case: 'a remaining count',
      allowanceB: threeLeft,
      expectedText: threeLeftText,
    },
    {
      case: 'no limit fields',
      allowanceB: { canCreate: true },
      expectedText: undefined,
    },
  ])(
    "does not carry account A's limit refusal over to account B with $case",
    async ({ allowanceB, expectedText }) => {
      getCreationAllowance
        .mockResolvedValueOnce({ canCreate: true, limit: 4, remaining: 2 })
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValue(allowanceB)
      createCommunity.mockRejectedValue(tooManyCommunities())
      await mountForm()
      await vi.waitFor(() =>
        expect(pageText()).toContain(
          'You can create 2 more communities this week.',
        ),
      )
      fill('orchids', 'Orchid Growers', 'Orchid growers.')
      submit()
      await vi.waitFor(() =>
        expect(limitNoticeText()).toContain(
          "You've reached the limit on communities you can create.",
        ),
      )

      profile.current = viewerB
      client.flushSync()

      await vi.waitFor(() => {
        if (expectedText) expect(pageText()).toContain(expectedText)
        expect(limitNoticeText()).toBe('')
      })
      expect(submitButton().disabled).toBe(false)
    },
  )

  it("clears the previous account's allowance when the viewer signs out", async () => {
    getCreationAllowance.mockResolvedValue(threeLeft)
    await mountForm()
    await vi.waitFor(() => expect(pageText()).toContain(threeLeftText))

    profile.current = undefined
    client.flushSync()
    await settle()

    expect(pageText()).not.toContain('more communities')
    expect(limitNoticeText()).toBe('')
  })

  it("drops account A's allowance when it arrives after the switch to account B", async () => {
    const allowanceA = deferred<unknown>()
    getCreationAllowance
      .mockReturnValueOnce(allowanceA.promise)
      .mockResolvedValue(threeLeft)
    await mountForm()

    profile.current = viewerB
    client.flushSync()
    await vi.waitFor(() => expect(pageText()).toContain(threeLeftText))

    allowanceA.resolve(limitReachedFull)
    await settle()

    expect(pageText()).toContain(threeLeftText)
    expect(limitNoticeText()).toBe('')
    expect(submitButton().disabled).toBe(false)
  })

  it("drops account A's allowance when it arrives after the viewer signs out", async () => {
    const allowanceA = deferred<unknown>()
    getCreationAllowance.mockReturnValueOnce(allowanceA.promise)
    await mountForm()

    profile.current = undefined
    client.flushSync()

    allowanceA.resolve({ canCreate: true, limit: 4, remaining: 3 })
    await settle()

    expect(pageText()).not.toContain('more communities')
    expect(limitNoticeText()).toBe('')
  })

  it('shows the refetched remaining count after a limit refusal when communities are free again', async () => {
    getCreationAllowance
      .mockResolvedValueOnce({ canCreate: true, limit: 4, remaining: 2 })
      .mockResolvedValueOnce({ canCreate: true, limit: 4, remaining: 1 })
    createCommunity.mockRejectedValue(tooManyCommunities())
    await mountForm()
    await vi.waitFor(() =>
      expect(pageText()).toContain(
        'You can create 2 more communities this week.',
      ),
    )
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()

    await vi.waitFor(() =>
      expect(getCreationAllowance).toHaveBeenCalledTimes(2),
    )
    await vi.waitFor(() =>
      expect(pageText()).toContain(
        'You can create 1 more community this week.',
      ),
    )
    expect(limitNoticeText()).toBe('')
    expect(submitButton().disabled).toBe(false)
  })

  it('keeps the refetched date when the first allowance request answers last', async () => {
    const firstAllowance = deferred<unknown>()
    getCreationAllowance
      .mockReturnValueOnce(firstAllowance.promise)
      .mockResolvedValueOnce(limitReachedFull)
    createCommunity.mockRejectedValue(tooManyCommunities())
    await mountForm()
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()
    await vi.waitFor(() =>
      expect(limitNoticeText()).toContain(
        'You can create another on Dec 13, 2026, 3:30 PM.',
      ),
    )

    firstAllowance.resolve({
      canCreate: true,
      limit: 4,
      remaining: 0,
      nextAvailableAt: '2026-12-10T09:00:00Z',
    })
    await settle()

    expect(limitNoticeText()).toContain(
      'You can create another on Dec 13, 2026, 3:30 PM.',
    )
    expect(pageText()).not.toContain('Dec 10, 2026')
  })

  it("ignores account A's limit refusal that arrives after the switch to account B", async () => {
    const createA = deferred<typeof createdOrchids>()
    getCreationAllowance
      .mockResolvedValueOnce({ canCreate: true, limit: 4, remaining: 2 })
      .mockResolvedValueOnce(threeLeft)
      .mockResolvedValue(limitReachedFull)
    createCommunity.mockReturnValue(createA.promise)
    await mountForm()
    await vi.waitFor(() =>
      expect(pageText()).toContain(
        'You can create 2 more communities this week.',
      ),
    )
    fill('orchids', 'Orchid Growers', 'Orchid growers.')
    submit()
    await vi.waitFor(() => expect(createCommunity).toHaveBeenCalledTimes(1))

    profile.current = viewerB
    client.flushSync()
    await vi.waitFor(() => expect(pageText()).toContain(threeLeftText))

    createA.reject(tooManyCommunities())
    await settle()
    await settle()

    expect(pageText()).toContain(threeLeftText)
    expect(limitNoticeText()).toBe('')
    expect(submitButton().disabled).toBe(false)
  })
})
