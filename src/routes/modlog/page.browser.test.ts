// @vitest-environment jsdom
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import type { ComponentProps } from 'svelte'
import type {
  AtUri,
  CID,
  ModerationActionView,
  ModerationAdminActionView,
} from '$lib/api/coves/types'
import english from '$lib/app/state/i18n/en.json'
import type { DID } from '$lib/types/atproto'
import { setPageUrl } from './page-url.test.svelte'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$app/state', async () => {
  const { testPage } = await import('./page-url.test.svelte')
  return { page: testPage }
})
const navigation = vi.hoisted(() => ({
  invalidateAll: vi.fn().mockResolvedValue(undefined),
  goto: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('$app/navigation', () => navigation)
const moderation = vi.hoisted(() => ({ openAdminAction: vi.fn() }))
vi.mock(
  '$lib/feature/moderation/moderation.svelte',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    openAdminAction: moderation.openAdminAction,
  }),
)
const api = vi.hoisted(() => ({
  listCommunities: vi.fn(),
  searchCommunities: vi.fn(),
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))
vi.mock('$lib/app/state/auth.svelte', () => ({
  profile: {
    current: { type: 'guest' },
    isAuthenticated: false,
    meta: { profile: 'guest' },
    sessionExpired: false,
  },
}))
async function svelteClientEntry(subpath: string): Promise<unknown> {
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

import ModlogPage from './+page.svelte'

/** jsdom has no Web Animations; finish Svelte transitions at once so popovers open and close. */
class InstantAnimation {
  currentTime = 0
  playState = 'finished'
  effect = null
  cancel(): void {}
  set onfinish(callback: (() => void) | null) {
    callback?.()
  }
}
Object.assign(Element.prototype, {
  animate: () => new InstantAnimation(),
  getAnimations: () => [],
})

const originalTimeZone = process.env.TZ
let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  navigation.invalidateAll.mockClear()
  navigation.goto.mockClear()
  moderation.openAdminAction.mockReset()
  api.listCommunities.mockReset()
  api.listCommunities.mockResolvedValue({ communities: [] })
  api.searchCommunities.mockReset()
  api.searchCommunities.mockResolvedValue({ communities: [] })
  setPageUrl('/modlog')
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.useRealTimers()
  if (originalTimeZone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimeZone
})

type ModlogPageData = ComponentProps<typeof ModlogPage>['data']

function mountPage(
  pageData: Partial<
    Pick<
      ModlogPageData,
      'actions' | 'errorCode' | 'cursor' | 'names' | 'restoreSnapshots'
    >
  > & {
    view?: 'public' | 'admin'
    adminViewAllowed?: boolean
    adminActions?: ModerationAdminActionView[]
    noticeCode?: 'CursorReset' | 'AdminAccessLost' | 'AdminViewUnavailable'
  },
) {
  const data = {
    sessionExpired: false,
    sessionGeneration: undefined,
    lang: 'en',
    session: null,
    authError: null,
    actions: [],
    view: 'public',
    adminViewAllowed: false,
    ...pageData,
  } as ModlogPageData
  mounted = client.mount(ModlogPage, { target, props: { data } })
  client.flushSync()
}

function expectModlogHref(
  href: string | undefined,
  params: Record<string, string>,
) {
  expect(href).toEqual(expect.any(String))
  if (!href) return
  const url = new URL(href, 'http://localhost')
  expect(url.pathname).toBe('/modlog')
  expect(Object.fromEntries(url.searchParams)).toEqual(params)
}

function collapsed(element: Element | null | undefined): string {
  return (element?.textContent ?? '').replace(/\s+/g, ' ').trim()
}

const listRoles = ['menuitem', 'menuitemradio', 'radio', 'option']

/**
 * A toolbar trigger: a button that is not a menu or list item, whose visible
 * text is exactly `text` (icons carry no text).
 */
function toolbarButton(text: string | RegExp): HTMLElement | undefined {
  return [
    ...document.body.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ].find(
    (element) =>
      !listRoles.includes(element.getAttribute('role') ?? '') &&
      (typeof text === 'string'
        ? collapsed(element) === text
        : text.test(collapsed(element))),
  )
}

/** "More filters", followed by the active-filter count when there is one. */
function moreFiltersButton(): HTMLElement | undefined {
  return toolbarButton(/^More filters\b/)
}

function menuItems(): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>(
      '[role="menuitem"], [role="menuitemradio"]',
    ),
  ]
}

function openActionMenu(current: string): void {
  const trigger = toolbarButton(current)
  expect(trigger).toBeDefined()
  trigger?.click()
  client.flushSync()
}

function pickAction(current: string, option: string): void {
  openActionMenu(current)
  const item = menuItems().find((element) => collapsed(element) === option)
  expect(item).toBeDefined()
  item?.click()
  client.flushSync()
}

function inputByLabel(text: string): HTMLInputElement | undefined {
  return [...document.body.querySelectorAll('input')].find(
    (input) =>
      input.getAttribute('aria-label') === text ||
      [...(input.labels ?? [])].some((label) => collapsed(label) === text),
  )
}

function openMoreFilters(): void {
  if (inputByLabel('Moderator')) return
  const trigger = moreFiltersButton()
  expect(trigger).toBeDefined()
  trigger?.click()
  client.flushSync()
}

function radioName(element: HTMLElement): string {
  const label = element.getAttribute('aria-label')
  if (label) return label
  if (element instanceof HTMLInputElement && element.labels?.length) {
    return collapsed(element.labels[0])
  }
  return collapsed(element)
}

function contentRadios(): HTMLElement[] {
  openMoreFilters()
  return [
    ...document.body.querySelectorAll<HTMLElement>(
      '[role="radio"], input[type="radio"]',
    ),
  ]
}

function radioChecked(element: HTMLElement | undefined): boolean {
  return element instanceof HTMLInputElement
    ? element.checked
    : element?.getAttribute('aria-checked') === 'true'
}

function contentRadio(name: string): HTMLElement | undefined {
  return contentRadios().find((element) => radioName(element) === name)
}

function pickContentType(name: string): void {
  const radio = contentRadio(name)
  expect(radio).toBeDefined()
  radio?.click()
  client.flushSync()
}

/** Sets a More filters input and commits it with a change event. */
function editInput(label: string, value: string): void {
  openMoreFilters()
  const input = inputByLabel(label)
  expect(input).toBeDefined()
  if (!input) return
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
  client.flushSync()
}

function chipParams(): (string | null)[] {
  return [...document.body.querySelectorAll('[data-filter-chip]')].map((chip) =>
    chip.getAttribute('data-filter-chip'),
  )
}

const gamingNames = {
  actorHandles: {},
  communityNames: { 'did:plc:gaming': 'Gaming' },
}

const booksCommunity = {
  did: 'did:plc:books' as DID,
  name: 'books',
  displayName: 'Books',
  subscriberCount: 0,
  memberCount: 3,
  postCount: 0,
}

/** Opens the community pill reading `current` and picks the option whose text includes `option`. */
async function pickCommunity(current: string, option: string): Promise<void> {
  const pill = toolbarButton(current)
  expect(pill).toBeDefined()
  pill?.click()
  client.flushSync()
  const item = () =>
    [
      ...document.body.querySelectorAll<HTMLElement>('button, [role="option"]'),
    ].find((element) => element !== pill && collapsed(element).includes(option))
  await vi.waitFor(() => expect(item()).toBeDefined())
  item()?.click()
  client.flushSync()
}

const oneAction: ModerationActionView = {
  ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-2' },
  action: 'remove',
  authorityDid: 'did:web:coves.test' as DID,
  scope: { kind: 'instance' },
  origin: 'local',
  createdAt: '2026-10-08T09:00:00.000Z',
}

const restoreAction: ModerationActionView = {
  ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'rs5' },
  action: 'restore',
  authorityDid: 'did:web:coves.test' as DID,
  scope: { kind: 'instance' },
  origin: 'local',
  createdAt: '2026-10-14T09:00:00.000Z',
  subject: {
    uri: 'at://did:plc:author/social.coves.community.postv2/p5' as AtUri,
  },
  reverses: { serviceDid: 'did:web:coves.test' as DID, actionId: 'r5' },
}

describe('moderation log page', () => {
  it('P1: eligible public view links to admin and denied public view has no switch', async () => {
    setPageUrl('/modlog?actor=x&cursor=c1')
    mountPage({ view: 'public', adminViewAllowed: true, actions: [oneAction] })
    const viewSwitch = target.querySelector('[data-modlog-view-switch]')
    expect(viewSwitch).not.toBeNull()
    const publicLink = viewSwitch?.querySelector('a[data-modlog-view="public"]')
    const adminLink = viewSwitch?.querySelector('a[data-modlog-view="admin"]')
    expect(publicLink).toBeInstanceOf(HTMLAnchorElement)
    expect(adminLink).toBeInstanceOf(HTMLAnchorElement)
    const viewMessages = (
      english.modlog as typeof english.modlog & {
        view?: { public?: string; admin?: string }
      }
    ).view
    expect(viewMessages?.public).toEqual(expect.any(String))
    expect(viewMessages?.admin).toEqual(expect.any(String))
    expect(publicLink?.textContent).toContain(viewMessages?.public)
    expect(adminLink?.textContent).toContain(viewMessages?.admin)
    expect(publicLink?.getAttribute('aria-current')).toBe('page')
    expect(adminLink?.hasAttribute('aria-current')).toBe(false)
    expectModlogHref(adminLink?.getAttribute('href') ?? undefined, {
      actor: 'x',
      view: 'admin',
    })

    if (mounted) await client.unmount(mounted, { outro: false })
    mounted = undefined
    mountPage({ view: 'public', adminViewAllowed: false, actions: [oneAction] })
    expect(target.querySelector('[data-modlog-view-switch]')).toBeNull()
    expect(target.querySelector('[data-action-id="act-2"]')).not.toBeNull()
  })

  it('P2: admin view links back to public filters and renders admin actions', () => {
    setPageUrl('/modlog?view=admin&action=retract-label&actor=x&cursor=c1')
    mountPage({
      view: 'admin',
      adminViewAllowed: true,
      adminActions: [
        {
          action: {
            ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'adm-1' },
            action: 'label',
            labelValue: 'nsfw',
            authorityDid: 'did:web:coves.test' as DID,
            scope: { kind: 'instance' },
            origin: 'local',
            createdAt: '2026-10-08T09:00:00.000Z',
          },
        },
      ],
      cursor: 'adm-2',
      names: { actorHandles: {}, communityNames: {} },
    })
    const publicLink = target.querySelector('a[data-modlog-view="public"]')
    const adminLink = target.querySelector('a[data-modlog-view="admin"]')
    expect(publicLink).toBeInstanceOf(HTMLAnchorElement)
    expect(adminLink).toBeInstanceOf(HTMLAnchorElement)
    expectModlogHref(publicLink?.getAttribute('href') ?? undefined, {
      actor: 'x',
    })
    expect(adminLink?.getAttribute('aria-current')).toBe('page')
    expect(publicLink?.hasAttribute('aria-current')).toBe(false)
    expect(target.querySelector('[data-action-id="adm-1"]')).not.toBeNull()
    const adminFilters = {
      view: 'admin',
      action: 'retract-label',
      actor: 'x',
    }
    expectModlogHref(
      target
        .querySelector('a[data-modlog-page="next"]')
        ?.getAttribute('href') ?? undefined,
      { ...adminFilters, cursor: 'adm-2' },
    )
    expectModlogHref(
      target
        .querySelector('a[data-modlog-page="newest"]')
        ?.getAttribute('href') ?? undefined,
      adminFilters,
    )
  })

  it.each([
    {
      name: 'an admin on the public view',
      url: '/modlog',
      pageData: { view: 'public' as const, adminViewAllowed: true },
      linked: true,
    },
    {
      name: 'an admin on the admin view',
      url: '/modlog?view=admin',
      pageData: {
        view: 'admin' as const,
        adminViewAllowed: true,
        adminActions: [],
        names: { actorHandles: {}, communityNames: {} },
      },
      linked: true,
    },
    {
      name: 'a non-admin',
      url: '/modlog',
      pageData: { view: 'public' as const, adminViewAllowed: false },
      linked: false,
    },
  ])('D7: $name sees admin links: $linked', ({ url, pageData, linked }) => {
    setPageUrl(url)
    mountPage({ ...pageData, actions: [oneAction] })

    expect(!!target.querySelector('a[href="/modlog/server-bans"]')).toBe(linked)
    const appealsLinks = [
      ...target.querySelectorAll('a[href="/modlog/appeals"]'),
    ]
    if (linked) {
      expect(appealsLinks).toHaveLength(1)
      expect(collapsed(appealsLinks[0])).toBe('Appeals')
    } else {
      expect(appealsLinks).toHaveLength(0)
    }
  })

  it.each([
    {
      view: 'public' as const,
      pageData: { view: 'public' as const, actions: [restoreAction] },
    },
    {
      view: 'admin' as const,
      pageData: {
        view: 'admin' as const,
        adminViewAllowed: true,
        adminActions: [{ action: restoreAction }],
        names: { actorHandles: {}, communityNames: {} },
      },
    },
  ])(
    'C17-W2: $view restore entry shows the reversed removal snapshot from page data',
    ({ view, pageData }) => {
      setPageUrl(view === 'admin' ? '/modlog?view=admin' : '/modlog')
      mountPage({
        ...pageData,
        restoreSnapshots: {
          'did:web:coves.test rs5': {
            text: 'Reversed removal marker text',
            capturedCid: 'bafyr5' as CID,
          },
        },
      })

      const entry = target.querySelector('[data-action-id="rs5"]')
      expect(entry).not.toBeNull()
      expect(entry?.textContent).toContain('Reversed removal marker text')
      expect(entry?.querySelector('details')).toBeNull()
    },
  )

  it('C3: the public Action menu offers All actions, Removals and Restores', () => {
    mountPage({ actions: [] })
    openActionMenu('All actions')
    expect(menuItems().map(collapsed)).toEqual([
      'All actions',
      'Removals',
      'Restores',
    ])
  })

  it('C3: the admin Action menu adds the NSFW label actions and labels the current action', () => {
    setPageUrl('/modlog?view=admin&action=retract-label&cursor=c1')
    mountPage({
      view: 'admin',
      adminViewAllowed: true,
      adminActions: [],
      names: { actorHandles: {}, communityNames: {} },
    })
    openActionMenu('NSFW label removals')
    expect(menuItems().map(collapsed)).toEqual([
      'All actions',
      'Removals',
      'Restores',
      'Server bans',
      'Lifted server bans',
      'NSFW labels',
      'NSFW label removals',
    ])
  })

  it('B3: a public label action without a community is ignored by the controls and empty state', () => {
    setPageUrl('/modlog?action=label')
    mountPage({ actions: [] })
    expect(toolbarButton('All actions')).toBeDefined()
    expect(target.textContent).toContain('No moderation actions yet')
    expect(target.textContent).not.toContain('No entries match these filters')
    openActionMenu('All actions')
    expect(menuItems().map(collapsed)).toEqual([
      'All actions',
      'Removals',
      'Restores',
    ])
  })

  it('B3: picking a community after a public label action without one navigates without the action', async () => {
    api.listCommunities.mockResolvedValue({ communities: [booksCommunity] })
    setPageUrl('/modlog?action=label')
    mountPage({ actions: [] })
    await pickCommunity('All communities', 'Books')
    expectModlogHref(navigation.goto.mock.calls.at(-1)?.[0], {
      community: 'did:plc:books',
    })
  })

  it('B3: with a community, the public Action menu adds the NSFW label actions', () => {
    setPageUrl('/modlog?community=did:plc:gaming')
    mountPage({ actions: [], names: gamingNames })
    openActionMenu('All actions')
    expect(menuItems().map(collapsed)).toEqual([
      'All actions',
      'Removals',
      'Restores',
      'NSFW labels',
      'NSFW label removals',
    ])
  })

  it('B3: a public community label action shows NSFW labels selected', () => {
    setPageUrl('/modlog?community=did:plc:gaming&action=label')
    mountPage({ actions: [], names: gamingNames })
    expect(toolbarButton('NSFW labels')).toBeDefined()
    expect(toolbarButton('All actions')).toBeUndefined()
  })

  it('B3: public fallback pagination keeps a community label action', () => {
    setPageUrl(
      '/modlog?view=admin&action=label&community=did:plc:gaming&cursor=c1',
    )
    mountPage({
      view: 'public',
      adminViewAllowed: false,
      actions: [oneAction],
      cursor: 'pub-2',
      names: gamingNames,
    })
    const next = target.querySelector('a[data-modlog-page="next"]')
    expect(next).toBeInstanceOf(HTMLAnchorElement)
    expectModlogHref(next?.getAttribute('href') ?? undefined, {
      action: 'label',
      community: 'did:plc:gaming',
      cursor: 'pub-2',
    })
  })

  it.each<{
    view: 'public' | 'admin'
    url: string
    params: Record<string, string>
  }>([
    {
      view: 'public',
      url: '/modlog?community=did:plc:gaming&action=label',
      params: {},
    },
    {
      view: 'admin',
      url: '/modlog?view=admin&community=did:plc:gaming&action=label',
      params: { view: 'admin', action: 'label' },
    },
  ])(
    'B4: clearing the community in the $view view navigates to $params',
    async ({ view, url, params }) => {
      setPageUrl(url)
      mountPage(
        view === 'admin'
          ? {
              view,
              adminViewAllowed: true,
              adminActions: [],
              names: gamingNames,
            }
          : { actions: [], names: gamingNames },
      )
      await pickCommunity('Gaming', 'All communities')
      expectModlogHref(navigation.goto.mock.calls.at(-1)?.[0], params)
    },
  )

  it.each<{
    name: string
    url: string
    view: 'public' | 'admin'
    current: string
    option: string
    params: Record<string, string>
  }>([
    {
      name: 'public Removals',
      url: '/modlog?actor=x&cursor=c1',
      view: 'public' as const,
      current: 'All actions',
      option: 'Removals',
      params: { actor: 'x', action: 'remove' },
    },
    {
      name: 'public All actions',
      url: '/modlog?action=restore&actor=x&cursor=c1',
      view: 'public' as const,
      current: 'Restores',
      option: 'All actions',
      params: { actor: 'x' },
    },
    {
      name: 'admin NSFW labels',
      url: '/modlog?view=admin&cursor=c1',
      view: 'admin' as const,
      current: 'All actions',
      option: 'NSFW labels',
      params: { view: 'admin', action: 'label' },
    },
  ])(
    'C3: picking $name navigates with the action and no cursor',
    ({ url, view, current, option, params }) => {
      setPageUrl(url)
      mountPage(
        view === 'admin'
          ? {
              view,
              adminViewAllowed: true,
              adminActions: [],
              names: { actorHandles: {}, communityNames: {} },
            }
          : { actions: [] },
      )
      pickAction(current, option)
      expect(navigation.goto).toHaveBeenCalledTimes(1)
      expectModlogHref(navigation.goto.mock.calls[0]?.[0], params)
      expect(navigation.goto.mock.calls[0]?.[1]).toEqual({
        keepFocus: true,
        noScroll: true,
      })
    },
  )

  it.each(['public' as const, 'admin' as const])(
    'C3: the %s view has no action-ID control',
    (view) => {
      setPageUrl(view === 'admin' ? '/modlog?view=admin' : '/modlog')
      mountPage(
        view === 'admin'
          ? {
              view,
              adminViewAllowed: true,
              adminActions: [],
              names: { actorHandles: {}, communityNames: {} },
            }
          : { actions: [] },
      )
      openMoreFilters()
      expect(inputByLabel('Action ID')).toBeUndefined()
      expect(document.body.querySelector('[name="actionId"]')).toBeNull()
      expect(document.body.textContent).not.toContain('Action ID')
    },
  )

  it('C16-B11: each admin entry displays its own actor and private note with its hidden subject', () => {
    setPageUrl('/modlog?view=admin')
    mountPage({
      view: 'admin',
      adminViewAllowed: true,
      adminActions: [
        {
          action: {
            ...oneAction,
            ref: { ...oneAction.ref, actionId: 'adm-1' },
          },
          actorDid: 'did:plc:first' as DID,
          privateNote: 'note one',
          privateSubject: {
            uri: 'at://did:plc:author/social.coves.community.postv2/one' as AtUri,
          },
        },
        {
          action: {
            ...oneAction,
            ref: { ...oneAction.ref, actionId: 'adm-2' },
          },
          actorDid: 'did:plc:second' as DID,
          privateNote: 'note two',
          privateSubject: {
            uri: 'at://did:plc:author/social.coves.community.postv2/two' as AtUri,
          },
        },
      ],
      names: {
        actorHandles: {
          'did:plc:first': 'first.admin',
          'did:plc:second': 'second.admin',
        },
        communityNames: {},
      },
    })

    const first = target.querySelector('[data-action-id="adm-1"]')
    const second = target.querySelector('[data-action-id="adm-2"]')
    expect(first).not.toBeNull()
    expect(second).not.toBeNull()
    expect(first?.textContent).toContain('@first.admin')
    expect(first?.textContent).toContain('Private note')
    expect(first?.textContent).toContain('note one')
    expect(first?.textContent).not.toContain('@second.admin')
    expect(first?.textContent).not.toContain('note two')
    expect(first?.textContent).toContain('Hidden from the public log')
    expect(second?.textContent).toContain('@second.admin')
    expect(second?.textContent).toContain('Private note')
    expect(second?.textContent).toContain('note two')
    expect(second?.textContent).not.toContain('@first.admin')
    expect(second?.textContent).not.toContain('note one')
    expect(second?.textContent).toContain('Hidden from the public log')
  })

  it('P3: lost admin access explains the public fallback', () => {
    const message = (
      english.modlog as typeof english.modlog & { adminAccessLost?: string }
    ).adminAccessLost
    expect(message).toEqual(expect.any(String))
    mountPage({
      view: 'public',
      adminViewAllowed: false,
      actions: [oneAction],
      noticeCode: 'AdminAccessLost',
    })
    expect(target.textContent).toContain(message)
  })

  it('P3: an unreadable admin authority explains the public fallback', () => {
    const message = (
      english.modlog as typeof english.modlog & {
        adminViewUnavailable?: string
      }
    ).adminViewUnavailable
    expect(message).toEqual(expect.any(String))
    mountPage({
      view: 'public',
      adminViewAllowed: false,
      actions: [oneAction],
      noticeCode: 'AdminViewUnavailable',
    })
    expect(target.textContent).toContain(message)
  })

  it('P4: public fallback pagination drops admin-only filters', () => {
    setPageUrl('/modlog?view=admin&action=retract-label&actor=x&cursor=c1')
    mountPage({
      view: 'public',
      adminViewAllowed: false,
      actions: [oneAction],
      cursor: 'pub-2',
    })
    const next = target.querySelector('a[data-modlog-page="next"]')
    expect(next).toBeInstanceOf(HTMLAnchorElement)
    expectModlogHref(next?.getAttribute('href') ?? undefined, {
      actor: 'x',
      cursor: 'pub-2',
    })
  })

  it('P5: a filter edit after the public fallback drops the admin view, admin-only filters and cursor', () => {
    setPageUrl('/modlog?view=admin&action=retract-label&actor=x&cursor=c1')
    mountPage({ view: 'public', adminViewAllowed: false, actions: [oneAction] })
    // The fallback loaded the newest public page, so there is no Newest link.
    expect(target.querySelector('[data-modlog-page="newest"]')).toBeNull()
    pickContentType('Posts')
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expectModlogHref(navigation.goto.mock.calls[0]?.[0], {
      actor: 'x',
      type: 'post',
    })
  })

  it('P5: an admin-only action filter does not count as active after the public fallback', () => {
    setPageUrl('/modlog?view=admin&action=label&cursor=c1')
    mountPage({ view: 'public', adminViewAllowed: false, actions: [] })
    expect(target.textContent).toContain('No moderation actions yet')
    expect(target.textContent).not.toContain('No entries match these filters')
  })

  it('P6: Clear filters in an empty filtered admin view stays in the admin view', () => {
    setPageUrl('/modlog?view=admin&actor=x')
    mountPage({
      view: 'admin',
      adminViewAllowed: true,
      adminActions: [],
      names: { actorHandles: {}, communityNames: {} },
    })
    const clear = target.querySelector('[data-modlog-clear-filters]')
    expect(clear).toBeInstanceOf(HTMLAnchorElement)
    expect(clear?.getAttribute('href')).toBe('/modlog?view=admin')
    clear?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
    )
    client.flushSync()
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expectModlogHref(navigation.goto.mock.calls[0]?.[0], { view: 'admin' })
    expect(navigation.goto.mock.calls[0]?.[1]).toEqual({
      keepFocus: true,
      noScroll: true,
    })
  })

  it('C14-B3: cursor URL without a next cursor offers Newest but not Next', () => {
    setPageUrl('/modlog?cursor=c1')
    mountPage({ actions: [oneAction] })
    expect(target.querySelector('[data-modlog-page="newest"]')).toBeInstanceOf(
      HTMLAnchorElement,
    )
    expect(target.querySelector('[data-modlog-page="next"]')).toBeNull()
  })

  it('C14-B4: Newest drops the cursor and keeps the actor filter', () => {
    const newestText = (
      english.modlog as typeof english.modlog & {
        pagination?: { newest?: string }
      }
    ).pagination?.newest
    expect(newestText).toEqual(expect.any(String))
    setPageUrl('/modlog?cursor=c1&actor=x')
    mountPage({ actions: [oneAction] })
    const newest = target.querySelector('[data-modlog-page="newest"]')
    expect(newest).toBeInstanceOf(HTMLAnchorElement)
    expectModlogHref(newest?.getAttribute('href') ?? undefined, { actor: 'x' })
    expect(newest?.textContent?.trim()).toBe(newestText)
  })

  it('C14-B5/C6: Older actions retains filters and adds the returned cursor on the first page', () => {
    setPageUrl('/modlog?action=remove&actor=x')
    mountPage({ actions: [oneAction], cursor: 'next1' })
    const next = target.querySelector('[data-modlog-page="next"]')
    expect(next).toBeInstanceOf(HTMLAnchorElement)
    expectModlogHref(next?.getAttribute('href') ?? undefined, {
      action: 'remove',
      actor: 'x',
      cursor: 'next1',
    })
    expect(next?.getAttribute('href')).toBe(
      '/modlog?action=remove&actor=x&cursor=next1',
    )
    expect(collapsed(next)).toBe('Older actions')
    expect(target.querySelector('[data-modlog-page="newest"]')).toBeNull()
  })

  it.each<{
    name: string
    url: string
    pageData: Pick<ModlogPageData, 'actions' | 'errorCode' | 'cursor'>
    selector: string
    init: MouseEventInit
    // undefined: the browser handles the click and goto is not called.
    expected?: {
      params: Record<string, string>
      options: { keepFocus: boolean; noScroll: boolean } | undefined
    }
  }>([
    {
      name: 'plain click on Next',
      url: '/modlog?action=remove&actor=x',
      pageData: { actions: [oneAction], cursor: 'next1' },
      selector: '[data-modlog-page="next"]',
      init: {},
      // Pagination uses SvelteKit's default scroll-to-top and focus reset.
      expected: {
        params: { action: 'remove', actor: 'x', cursor: 'next1' },
        options: undefined,
      },
    },
    {
      name: 'ctrl click on Next',
      url: '/modlog?action=remove&actor=x',
      pageData: { actions: [oneAction], cursor: 'next1' },
      selector: '[data-modlog-page="next"]',
      init: { ctrlKey: true },
      expected: undefined,
    },
    {
      name: 'plain click on Newest',
      url: '/modlog?cursor=c1&actor=x',
      pageData: { actions: [oneAction] },
      selector: '[data-modlog-page="newest"]',
      init: {},
      expected: { params: { actor: 'x' }, options: undefined },
    },
    {
      name: 'plain click on Clear filters after invalid filters',
      url: '/modlog?origin=bogus',
      pageData: { actions: [], errorCode: 'InvalidFilters' },
      selector: '[data-modlog-clear-filters]',
      init: {},
      expected: { params: {}, options: { keepFocus: true, noScroll: true } },
    },
    {
      name: 'plain click on Clear filters with no matches',
      url: '/modlog?actor=x',
      pageData: { actions: [] },
      selector: '[data-modlog-clear-filters]',
      init: {},
      expected: { params: {}, options: { keepFocus: true, noScroll: true } },
    },
  ])(
    'C14-B11: a $name respects browser navigation semantics',
    ({ url, pageData, selector, init, expected }) => {
      setPageUrl(url)
      mountPage(pageData)
      const link = target.querySelector(selector)
      expect(link).toBeInstanceOf(HTMLAnchorElement)
      const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        button: 0,
        ...init,
      })
      // Cancel only after the page's handler so jsdom does not try navigation.
      let preventedByPage: boolean | undefined
      const record = (event: Event) => {
        preventedByPage = event.defaultPrevented
        event.preventDefault()
      }
      document.addEventListener('click', record)
      try {
        link?.dispatchEvent(click)
        client.flushSync()
      } finally {
        document.removeEventListener('click', record)
      }
      expect(preventedByPage).toBe(expected !== undefined)
      if (expected) {
        expect(navigation.goto).toHaveBeenCalledTimes(1)
        expectModlogHref(navigation.goto.mock.calls[0]?.[0], expected.params)
        expect(navigation.goto.mock.calls[0]?.[1]).toEqual(expected.options)
      } else {
        expect(navigation.goto).not.toHaveBeenCalled()
      }
    },
  )

  it('C14-B12: Next is withheld while a filter edit is loading', () => {
    setPageUrl('/modlog?actor=x')
    mountPage({ actions: [oneAction], cursor: 'next1' })
    editInput('Moderator', 'y')
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expect(target.querySelector('[data-modlog-page="next"]')).toBeNull()
  })

  it('C14-B12: Next is withheld while a Newest load is pending', () => {
    setPageUrl('/modlog?cursor=c1')
    mountPage({ actions: [oneAction], cursor: 'c2' })
    const newest = target.querySelector('[data-modlog-page="newest"]')
    expect(newest).toBeInstanceOf(HTMLAnchorElement)
    newest?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
    )
    client.flushSync()
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expectModlogHref(navigation.goto.mock.calls[0]?.[0], {})
    expect(navigation.goto.mock.calls[0]?.[1]).toBeUndefined()
    expect(target.querySelector('[data-modlog-page="next"]')).toBeNull()
  })

  it('C14-B12: the empty state follows the loaded filters while an edit is pending', () => {
    setPageUrl('/modlog?actor=x')
    mountPage({ actions: [] })
    editInput('Moderator', '')
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expect(target.textContent).toContain('No entries match these filters')
    expect(target.textContent).not.toContain('No moderation actions yet')
  })

  it('C14-B8: invalid filters show an explanation and a clear-filters link', () => {
    const messages = english.modlog as typeof english.modlog & {
      invalidFilters?: string
      clearFilters?: string
    }
    expect(messages.invalidFilters).toEqual(expect.any(String))
    expect(messages.clearFilters).toEqual(expect.any(String))
    setPageUrl('/modlog?origin=bogus')
    mountPage({ actions: [], errorCode: 'InvalidFilters' })
    expect(target.textContent).toContain(messages.invalidFilters)
    const clear = target.querySelector('[data-modlog-clear-filters]')
    expect(clear).toBeInstanceOf(HTMLAnchorElement)
    expect(clear?.getAttribute('href')).toBe('/modlog')
    expect(clear?.textContent?.trim()).toBe(messages.clearFilters)
    expect(target.textContent).not.toContain('No moderation actions yet')
  })

  it.each([
    { name: 'actor', url: '/modlog?actor=x', filtered: true },
    { name: 'type', url: '/modlog?type=post', filtered: true },
    { name: 'cursor-only', url: '/modlog?cursor=c1', filtered: false },
    { name: 'empty actor', url: '/modlog?actor=', filtered: false },
  ])(
    'C14-B9: $name empty result shows the right empty state',
    ({ url, filtered }) => {
      setPageUrl(url)
      mountPage({ actions: [] })
      if (filtered) {
        expect(target.textContent).toContain('No entries match these filters')
        const noMatches = (
          english.modlog as typeof english.modlog & { noMatches?: string }
        ).noMatches
        expect(noMatches).toEqual(expect.any(String))
        expect(noMatches).toBe('No entries match these filters')
        const clear = target.querySelector('[data-modlog-clear-filters]')
        expect(clear).toBeInstanceOf(HTMLAnchorElement)
        expect(clear?.getAttribute('href')).toBe('/modlog')
        expect(target.textContent).not.toContain('No moderation actions yet')
      } else {
        expect(target.textContent).toContain('No moderation actions yet')
        expect(target.textContent).not.toContain(
          'No entries match these filters',
        )
      }
    },
  )

  it('C14-B10: cursor reset notice appears alongside recovered actions', () => {
    const cursorReset = (
      english.modlog as typeof english.modlog & { cursorReset?: string }
    ).cursorReset
    expect(cursorReset).toEqual(expect.any(String))
    setPageUrl('/modlog?cursor=bad')
    mountPage({ actions: [oneAction], noticeCode: 'CursorReset' })
    expect(target.textContent).toContain(cursorReset)
    expect(target.querySelector('[data-action-id="act-2"]')).not.toBeNull()
  })

  it('B6: explains that a successful empty log has no actions yet', () => {
    mountPage({ actions: [] })
    expect(target.textContent).toContain('No moderation actions yet')
  })

  it('B8: explains an unavailable log and retries instead of showing the empty state', () => {
    const unavailable = (
      english.routes.modlog as typeof english.routes.modlog & {
        unavailable?: string
      }
    ).unavailable
    expect(unavailable).toEqual(expect.any(String))
    mountPage({ actions: [], errorCode: 'ModerationUnavailable' })
    expect(target.textContent).toContain(unavailable)
    expect(target.textContent).not.toContain('No moderation actions yet')
    const retry = [...target.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Retry',
    )
    expect(retry).toBeDefined()
    retry?.click()
    expect(navigation.invalidateAll).toHaveBeenCalledTimes(1)
  })

  it('C5: the content type radios are exactly All, Posts and Comments', () => {
    mountPage({ actions: [] })
    const radios = contentRadios()
    expect(radios.map(radioName)).toEqual(['All', 'Posts', 'Comments'])
    expect(radios.map(radioChecked)).toEqual([true, false, false])
  })

  it('B9/C5: chips cover URL-only filters and the active More filters', () => {
    setPageUrl(
      '/modlog?subject=at://did:plc:a/social.coves.community.postv2/r1&origin=local&authority=did:plc:s&collection=social.coves.community.post&actor=x',
    )
    mountPage({ actions: [] })
    expect([...chipParams()].sort()).toEqual([
      'actor',
      'authority',
      'collection',
      'origin',
      'subject',
    ])
  })

  it.each([
    { collection: 'social.coves.community.postv2', radio: 'Posts' },
    { collection: 'social.coves.community.comment', radio: 'Comments' },
  ])(
    'B9/C5: the $collection collection is the $radio content type, shown as a type chip',
    ({ collection, radio }) => {
      setPageUrl(`/modlog?collection=${collection}`)
      mountPage({ actions: [] })
      expect(chipParams()).toEqual(['type'])
      expect(radioChecked(contentRadio(radio))).toBe(true)
    },
  )

  it.each([
    { url: '/modlog', label: 'More filters' },
    {
      url: '/modlog?action=remove&community=did:plc:g&origin=local',
      label: 'More filters',
    },
    {
      url: '/modlog?actor=alice&since=2026-10-01T00:00:00Z',
      label: 'More filters 2',
    },
    {
      url: '/modlog?type=post&actor=a&since=2026-10-01T00:00:00Z&until=2026-10-10T00:00:00Z',
      label: 'More filters 3',
    },
  ])('C5: $url labels the More filters button "$label"', ({ url, label }) => {
    setPageUrl(url)
    mountPage({ actions: [] })
    expect(collapsed(moreFiltersButton())).toBe(label)
  })

  it.each([
    {
      name: 'Posts chip from the postv2 collection',
      url: '/modlog?collection=social.coves.community.postv2&actor=alice&cursor=c1',
      param: 'type',
      href: '/modlog?actor=alice',
    },
    {
      name: 'date range chip',
      url: '/modlog?since=2026-10-01T00:00:00Z&until=2026-10-10T00:00:00Z&actor=a',
      param: 'dates',
      href: '/modlog?actor=a',
    },
    {
      name: 'moderator chip',
      url: '/modlog?actor=a&type=post&cursor=c1',
      param: 'actor',
      href: '/modlog?type=post',
    },
  ])(
    'C5: removing the $name drops only that filter',
    ({ url, param, href }) => {
      setPageUrl(url)
      mountPage({ actions: [] })
      const chip = target.querySelector(`[data-filter-chip="${param}"]`)
      expect(chip).toBeInstanceOf(HTMLAnchorElement)
      expect(chip?.getAttribute('href')).toBe(href)
      clickChip(param)
      expect(navigation.goto).toHaveBeenCalledTimes(1)
      expect(navigation.goto.mock.calls[0]?.[0]).toBe(href)
    },
  )

  it('C5: the toolbar offers Clear filters only while a filter is active, and it keeps the admin view', async () => {
    const clearFilters = () =>
      [...document.body.querySelectorAll<HTMLElement>('a, button')].find(
        (element) => collapsed(element) === 'Clear filters',
      )
    setPageUrl('/modlog?view=admin')
    const adminPage = {
      view: 'admin' as const,
      adminViewAllowed: true,
      adminActions: [{ action: oneAction }],
      names: { actorHandles: {}, communityNames: {} },
    }
    mountPage(adminPage)
    expect(clearFilters()).toBeUndefined()

    if (mounted) await client.unmount(mounted, { outro: false })
    mounted = undefined
    setPageUrl('/modlog?view=admin&actor=x&cursor=c1')
    mountPage(adminPage)
    const clear = clearFilters()
    expect(clear).toBeDefined()
    clear?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }),
    )
    client.flushSync()
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expect(navigation.goto.mock.calls[0]?.[0]).toBe('/modlog?view=admin')
  })

  it.each<{
    name: string
    url: string
    edit: () => void
    params: Record<string, string>
  }>([
    {
      name: 'Comments content type',
      url: '/modlog?actor=x&cursor=c1',
      edit: () => pickContentType('Comments'),
      params: { actor: 'x', type: 'comment' },
    },
    {
      name: 'All content type',
      url: '/modlog?collection=social.coves.community.postv2&actor=x&cursor=c1',
      edit: () => pickContentType('All'),
      params: { actor: 'x' },
    },
    {
      name: 'Moderator input',
      url: '/modlog?community=g&cursor=c1',
      edit: () => editInput('Moderator', 'bob.test'),
      params: { community: 'g', actor: 'bob.test' },
    },
    {
      name: 'From date',
      url: '/modlog?actor=x&since=2026-09-01T00:00:00Z&until=2026-10-04T00:00:00Z&cursor=c1',
      edit: () => editInput('From', '2026-10-01'),
      params: {
        actor: 'x',
        since: '2026-10-01T00:00:00Z',
        until: '2026-10-04T00:00:00Z',
      },
    },
    {
      name: 'To date',
      url: '/modlog?actor=x&since=2026-09-01T00:00:00Z&until=2026-10-04T00:00:00Z&cursor=c1',
      edit: () => editInput('To', '2026-10-05'),
      params: {
        actor: 'x',
        since: '2026-09-01T00:00:00Z',
        until: '2026-10-06T00:00:00Z',
      },
    },
  ])(
    'B11/C5: changing the $name navigates with the new filter and no cursor',
    ({ url, edit, params }) => {
      setPageUrl(url)
      mountPage({ actions: [] })
      edit()
      expect(navigation.goto).toHaveBeenCalledTimes(1)
      expectModlogHref(navigation.goto.mock.calls[0]?.[0], params)
      expect(navigation.goto.mock.calls[0]?.[1]).toEqual({
        keepFocus: true,
        noScroll: true,
      })
    },
  )

  it.each<{
    name: string
    first: () => void
    second: () => void
    params: Record<string, string>
  }>([
    {
      name: 'action then moderator',
      first: () => pickAction('All actions', 'Removals'),
      second: () => editInput('Moderator', 'alice'),
      params: { action: 'remove', actor: 'alice' },
    },
    {
      name: 'from then to',
      first: () => editInput('From', '2026-10-01'),
      second: () => editInput('To', '2026-10-03'),
      params: {
        since: '2026-10-01T00:00:00Z',
        until: '2026-10-04T00:00:00Z',
      },
    },
  ])(
    'B11/C3b: a second edit ($name) before page.url updates keeps the first edit',
    ({ first, second, params }) => {
      setPageUrl('/modlog')
      mountPage({ actions: [] })
      first()
      second()
      expect(navigation.goto).toHaveBeenCalledTimes(2)
      expectModlogHref(navigation.goto.mock.calls[1]?.[0], params)
    },
  )

  function clickChip(param: string, init: MouseEventInit = {}): MouseEvent {
    const chip = target.querySelector(`[data-filter-chip="${param}"]`)
    expect(chip).toBeInstanceOf(HTMLAnchorElement)
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
      ...init,
    })
    chip?.dispatchEvent(event)
    client.flushSync()
    return event
  }

  it('B11: a control edit after a chip removal, before page.url updates, keeps the removal', () => {
    setPageUrl('/modlog?origin=local&actor=x')
    mountPage({ actions: [] })
    expect(clickChip('origin').defaultPrevented).toBe(true)
    editInput('Moderator', 'bob.test')
    expect(navigation.goto).toHaveBeenCalledTimes(2)
    expectModlogHref(navigation.goto.mock.calls[0]?.[0], { actor: 'x' })
    expect(navigation.goto.mock.calls[0]?.[1]).toEqual({
      keepFocus: true,
      noScroll: true,
    })
    expectModlogHref(navigation.goto.mock.calls[1]?.[0], { actor: 'bob.test' })
  })

  it('B11: a second chip removal before page.url updates keeps the first removal', () => {
    setPageUrl('/modlog?origin=local&authority=did:plc:s&actor=x')
    mountPage({ actions: [] })
    clickChip('origin')
    clickChip('authority')
    expect(navigation.goto).toHaveBeenCalledTimes(2)
    expectModlogHref(navigation.goto.mock.calls[1]?.[0], { actor: 'x' })
  })

  it.each<{ name: string; init: MouseEventInit }>([
    { name: 'ctrl', init: { ctrlKey: true } },
    { name: 'meta', init: { metaKey: true } },
    { name: 'shift', init: { shiftKey: true } },
    { name: 'alt', init: { altKey: true } },
    { name: 'middle button', init: { button: 1 } },
  ])('B10: a $name click on a chip is left to the browser', ({ init }) => {
    setPageUrl('/modlog?origin=local')
    mountPage({ actions: [] })
    // Records what the page decided, then cancels so jsdom does not try to
    // follow the link (it cannot navigate and logs an error).
    let preventedByPage: boolean | undefined
    const record = (event: Event) => {
      preventedByPage = event.defaultPrevented
      event.preventDefault()
    }
    document.addEventListener('click', record)
    try {
      clickChip('origin', init)
    } finally {
      document.removeEventListener('click', record)
    }
    expect(preventedByPage).toBe(false)
    expect(navigation.goto).not.toHaveBeenCalled()
  })

  it('B12: control values reflect the URL filters and inclusive dates', () => {
    setPageUrl(
      '/modlog?action=restore&type=comment&community=g&actor=x&since=2026-10-01T00:00:00Z&until=2026-10-04T00:00:00Z',
    )
    mountPage({ actions: [] })
    expect(toolbarButton('Restores')).toBeDefined()
    expect(collapsed(moreFiltersButton())).toBe('More filters 3')
    expect(radioChecked(contentRadio('Comments'))).toBe(true)
    expect(inputByLabel('Moderator')?.value).toBe('x')
    expect(inputByLabel('From')?.value).toBe('2026-10-01')
    expect(inputByLabel('To')?.value).toBe('2026-10-03')
  })

  it('B13/C3b: the toolbar follows page.url changes after mounting (Back/Forward)', () => {
    setPageUrl('/modlog?action=remove&origin=local')
    mountPage({
      actions: [],
      names: {
        actorHandles: {},
        communityNames: { 'did:plc:gaming': 'Gaming' },
      },
    })
    expect(toolbarButton('Removals')).toBeDefined()
    expect(toolbarButton('All communities')).toBeDefined()
    expect(collapsed(moreFiltersButton())).toBe('More filters')
    expect(chipParams()).toEqual(['origin'])

    setPageUrl('/modlog?action=restore&type=comment&community=did:plc:gaming')
    client.flushSync()
    expect(toolbarButton('Restores')).toBeDefined()
    expect(toolbarButton('Removals')).toBeUndefined()
    expect(toolbarButton('Gaming')).toBeDefined()
    expect(toolbarButton('All communities')).toBeUndefined()
    expect(collapsed(moreFiltersButton())).toBe('More filters 1')
    expect(chipParams()).toEqual(['type'])
  })

  it('C4: the community pill shows the resolved ?community name and picking one navigates with its DID', async () => {
    api.listCommunities.mockResolvedValue({
      communities: [
        {
          did: 'did:plc:books' as DID,
          name: 'books',
          displayName: 'Books',
          subscriberCount: 0,
          memberCount: 3,
          postCount: 0,
        },
      ],
    })
    setPageUrl('/modlog?community=did:plc:gaming&actor=x&cursor=c1')
    mountPage({
      actions: [oneAction],
      names: {
        actorHandles: {},
        communityNames: { 'did:plc:gaming': 'Gaming' },
      },
    })
    const pill = toolbarButton('Gaming')
    expect(pill).toBeDefined()
    pill?.click()
    client.flushSync()
    const books = () =>
      [
        ...document.body.querySelectorAll<HTMLElement>(
          'button, [role="option"]',
        ),
      ].find((element) => collapsed(element).includes('Books'))
    await vi.waitFor(() => expect(books()).toBeDefined())
    books()?.click()
    client.flushSync()
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expectModlogHref(navigation.goto.mock.calls[0]?.[0], {
      actor: 'x',
      community: 'did:plc:books',
    })
    expect(navigation.goto.mock.calls[0]?.[1]).toEqual({
      keepFocus: true,
      noScroll: true,
    })
  })

  it('C4: the community pill shows ?community=constructor as given when no name resolved', () => {
    setPageUrl('/modlog?community=constructor')
    mountPage({
      actions: [oneAction],
      names: { actorHandles: {}, communityNames: {} },
    })

    expect(document.body.textContent).not.toContain('[native code]')
    expect(toolbarButton('constructor')).toBeDefined()
  })

  it('C2b: Restore appears only on a removal no restore on the page reverses, and opens that subject', () => {
    const removal = (actionId: string, uri: string) => ({
      action: {
        ...oneAction,
        ref: { ...oneAction.ref, actionId },
        subject: { uri: uri as AtUri },
      },
    })
    setPageUrl('/modlog?view=admin')
    mountPage({
      view: 'admin',
      adminViewAllowed: true,
      adminActions: [
        {
          action: {
            ...restoreAction,
            ref: { ...restoreAction.ref, actionId: 'adm-rs' },
            subject: {
              uri: 'at://did:plc:author/social.coves.community.postv2/p2' as AtUri,
            },
            reverses: {
              serviceDid: 'did:web:coves.test' as DID,
              actionId: 'adm-r2',
            },
          },
        },
        removal(
          'adm-r1',
          'at://did:plc:author/social.coves.community.postv2/p1',
        ),
        removal(
          'adm-r2',
          'at://did:plc:author/social.coves.community.postv2/p2',
        ),
      ],
      names: { actorHandles: {}, communityNames: {} },
    })
    const restoreButtons = (actionId: string) =>
      [
        ...(target
          .querySelector(`[data-action-id="${actionId}"]`)
          ?.querySelectorAll('button') ?? []),
      ].filter((button) => collapsed(button) === 'Restore')
    expect(restoreButtons('adm-r1')).toHaveLength(1)
    expect(restoreButtons('adm-r2')).toHaveLength(0)
    expect(restoreButtons('adm-rs')).toHaveLength(0)

    restoreButtons('adm-r1')[0]?.click()
    client.flushSync()
    expect(moderation.openAdminAction).toHaveBeenCalledTimes(1)
    const request = moderation.openAdminAction.mock.calls[0]?.[0] as
      { mode: string; subject: unknown } | undefined
    expect(request?.mode).toBe('restore')
    expect(request?.subject).toEqual({
      kind: 'post',
      uri: 'at://did:plc:author/social.coves.community.postv2/p1',
    })
  })

  it('C6: entries are grouped under Today, Yesterday and short-date headings', () => {
    // The page groups by the viewer's time zone; pin it so noon UTC entries
    // fall on their UTC dates whatever the host's zone.
    process.env.TZ = 'UTC'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-15T12:00:00.000Z'))
    const at = (actionId: string, createdAt: string): ModerationActionView => ({
      ...oneAction,
      ref: { ...oneAction.ref, actionId },
      createdAt,
    })
    mountPage({
      actions: [
        at('d-today', '2026-10-15T12:00:00.000Z'),
        at('d-yesterday', '2026-10-14T12:00:00.000Z'),
        at('d-oct12', '2026-10-12T12:00:00.000Z'),
        at('d-last-year', '2025-10-12T12:00:00.000Z'),
      ],
    })
    const sequence = [
      ...target.querySelectorAll('h2, h3, [data-action-id]'),
    ].map((element) =>
      element.hasAttribute('data-action-id')
        ? element.getAttribute('data-action-id')
        : collapsed(element),
    )
    expect(sequence).toEqual([
      'Today',
      'd-today',
      'Yesterday',
      'd-yesterday',
      'Oct 12',
      'd-oct12',
      'Oct 12, 2025',
      'd-last-year',
    ])
  })
  it("F2: after mounting, day headings follow the viewer's time zone", () => {
    process.env.TZ = 'Pacific/Auckland'
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-20T00:00:00.000Z'))
    mountPage({
      actions: [
        {
          ...oneAction,
          ref: { ...oneAction.ref, actionId: 'nz-noon' },
          createdAt: '2026-10-12T12:00:00.000Z',
        },
      ],
    })
    const headings = [...target.querySelectorAll('h2, h3')].map(collapsed)
    expect(headings).toContain('Oct 13')
    expect(headings).not.toContain('Oct 12')
  })

  it.each([
    {
      name: 'with the InvalidFilters error',
      errorCode: 'InvalidFilters' as const,
    },
    { name: 'before the load answers', errorCode: undefined },
  ])(
    'F1: a reversed date range ($name) still renders with a dates chip that clears it',
    ({ errorCode }) => {
      // Node's Intl accepts a reversed range, but engines on the older
      // ECMA-402 rule (still shipping in browsers) throw a RangeError.
      const formatRange = Intl.DateTimeFormat.prototype.formatRange
      const reversedRangeThrows = vi.spyOn(
        Intl.DateTimeFormat.prototype,
        'formatRange',
      )
      onTestFinished(() => reversedRangeThrows.mockRestore())
      reversedRangeThrows.mockImplementation(function (
        this: Intl.DateTimeFormat,
        start,
        end,
      ) {
        if (Number(start) > Number(end)) {
          throw new RangeError('startDate is after endDate')
        }
        return formatRange.call(this, start, end)
      })
      setPageUrl(
        '/modlog?since=2026-10-10T00:00:00Z&until=2026-10-02T00:00:00Z',
      )
      mountPage({ actions: [], ...(errorCode ? { errorCode } : {}) })
      expect(chipParams()).toEqual(['dates'])
      const chip = target.querySelector('[data-filter-chip="dates"]')
      expect(chip?.getAttribute('href')).toBe('/modlog')
      if (errorCode) {
        expect(
          target
            .querySelector('[data-modlog-clear-filters]')
            ?.getAttribute('href'),
        ).toBe('/modlog')
      }
    },
  )

  it('R2: a pre-1970 until in the URL renders the toolbar with no dates filter', () => {
    setPageUrl('/modlog?until=0000-01-01T00:00:00Z')
    mountPage({ actions: [] })
    expect(collapsed(moreFiltersButton())).toBe('More filters')
    expect(chipParams()).toEqual([])
  })

  it.each<{
    name: string
    url: string
    label: string
    value: string
    params: Record<string, string> | undefined
  }>([
    {
      name: 'a partly typed From year',
      url: '/modlog?actor=x',
      label: 'From',
      value: '0002-10-16',
      params: undefined,
    },
    {
      name: 'a partly typed To year',
      url: '/modlog?actor=x',
      label: 'To',
      value: '0202-10-16',
      params: undefined,
    },
    {
      name: 'a full From date',
      url: '/modlog?actor=x',
      label: 'From',
      value: '2026-10-16',
      params: { actor: 'x', since: '2026-10-16T00:00:00Z' },
    },
    {
      name: 'a cleared From date',
      url: '/modlog?actor=x&since=2026-10-01T00:00:00Z',
      label: 'From',
      value: '',
      params: { actor: 'x' },
    },
  ])(
    'R3: changing the date input to $name navigates only for a usable date',
    ({ url, label, value, params }) => {
      setPageUrl(url)
      mountPage({ actions: [] })
      editInput(label, value)
      if (params === undefined) {
        expect(navigation.goto).not.toHaveBeenCalled()
      } else {
        expect(navigation.goto).toHaveBeenCalledTimes(1)
        expectModlogHref(navigation.goto.mock.calls[0]?.[0], params)
      }
    },
  )

  it('R4: picking an Action option returns focus to the Action pill', async () => {
    mountPage({ actions: [] })
    const trigger = toolbarButton('All actions')
    openActionMenu('All actions')
    const item = menuItems().find(
      (element) => collapsed(element) === 'Removals',
    )
    expect(item).toBeDefined()
    item?.focus()
    item?.click()
    client.flushSync()
    await new Promise((done) => setTimeout(done, 0))
    expect(document.activeElement).toBe(trigger)
  })

  it('R4: Done in More filters returns focus to the More filters pill', async () => {
    mountPage({ actions: [] })
    const trigger = moreFiltersButton()
    openMoreFilters()
    const done = [...document.body.querySelectorAll('button')].find(
      (button) => collapsed(button) === 'Done',
    )
    expect(done).toBeDefined()
    done?.focus()
    done?.click()
    client.flushSync()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(document.activeElement).toBe(trigger)
  })

  it('R5: Action menu items are radios checked only for the current action', () => {
    setPageUrl('/modlog?action=restore')
    mountPage({ actions: [] })
    openActionMenu('Restores')
    const items = menuItems()
    expect(items.map((item) => item.getAttribute('role'))).toEqual([
      'menuitemradio',
      'menuitemradio',
      'menuitemradio',
    ])
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'false',
      'true',
    ])
  })

  function resetButton(): HTMLButtonElement | undefined {
    openMoreFilters()
    return [...document.body.querySelectorAll('button')].find(
      (button) => collapsed(button) === 'Reset',
    )
  }

  it('C5: Reset keeps the action and community and drops the More filters and cursor', () => {
    setPageUrl(
      '/modlog?action=remove&community=did:plc:g&type=post&actor=a&since=2026-10-01T00:00:00Z&until=2026-10-04T00:00:00Z&cursor=c1',
    )
    mountPage({ actions: [] })
    const reset = resetButton()
    expect(reset?.disabled).toBe(false)
    reset?.click()
    client.flushSync()
    expect(navigation.goto).toHaveBeenCalledTimes(1)
    expectModlogHref(navigation.goto.mock.calls[0]?.[0], {
      action: 'remove',
      community: 'did:plc:g',
    })
  })

  it('C5: Reset is disabled when no More filter is set', () => {
    setPageUrl('/modlog?action=remove&community=did:plc:g')
    mountPage({ actions: [] })
    expect(resetButton()?.disabled).toBe(true)
  })

  it('C5: the dates chip reads the UTC days in a time zone behind UTC', () => {
    process.env.TZ = 'America/Los_Angeles'
    setPageUrl('/modlog?since=2026-10-01T00:00:00Z&until=2026-10-04T00:00:00Z')
    mountPage({ actions: [] })
    const chip = target.querySelector('[data-filter-chip="dates"]')
    expect(collapsed(chip)).toBe('Oct 1 – 3, 2026')
    expect(chip?.getAttribute('aria-label')).toBe(
      'Remove filter Oct 1\u2009–\u20093, 2026',
    )
  })

  it.each([
    { input: '@alice.test', actor: 'alice.test' },
    { input: 'did:plc:abc', actor: 'did:plc:abc' },
  ])(
    'F3: the Moderator input "$input" navigates with actor=$actor',
    ({ input, actor }) => {
      setPageUrl('/modlog')
      mountPage({ actions: [] })
      editInput('Moderator', input)
      expect(navigation.goto).toHaveBeenCalledTimes(1)
      expectModlogHref(navigation.goto.mock.calls[0]?.[0], { actor })
    },
  )
})
