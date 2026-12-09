// @vitest-environment jsdom
/**
 * Write controls ask the shared sign-in prompt before touching the API. A
 * guest gets the prompt; an expired session gets neither the prompt nor a
 * toast, because the session recovery banner already speaks for it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { get } from 'svelte/store'
import type {
  AtUri,
  CID,
  CommentView,
  CommunityRef,
  CommunityViewDetailed,
  CommunityViewerState,
  PostStats,
  PostView,
  PostViewerState,
  ProfileViewDetailed,
} from '$lib/api/coves/types'
import type { ServerSession } from '$lib/app/state/auth.svelte'
import type { DID, Handle } from '$lib/types/atproto'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
vi.mock('$lib/app/state/instance/env', () => ({
  DEFAULT_INSTANCE_URL: 'http://localhost:8081',
  LINKED_INSTANCE_URL: undefined,
}))
vi.mock('$app/state', () => ({
  page: {
    state: {},
    url: new URL('http://localhost/c/community.test/post/author.test/one'),
    data: {},
    params: {},
    route: { id: '/c/[handle=handle]/post/[owner=actor]/[rkey]' },
    status: 200,
  },
  navigating: { to: null },
}))
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  invalidate: vi.fn(async () => {}),
  invalidateAll: vi.fn(async () => {}),
  pushState: vi.fn(),
  replaceState: vi.fn(),
  afterNavigate: vi.fn(),
  beforeNavigate: vi.fn(),
}))
const api = vi.hoisted(() => ({
  createVote: vi.fn(),
  deleteVote: vi.fn(),
  createComment: vi.fn(),
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  blockUser: vi.fn(),
  unblockUser: vi.fn(),
  blockCommunity: vi.fn(),
  unblockCommunity: vi.fn(),
  deletePost: vi.fn(),
  resolveHandle: vi.fn(async () => ({ did: 'did:plc:mentioned' })),
  getCommunity: vi.fn(async () => ({ did: 'did:plc:community' })),
}))
vi.mock('$lib/api/client.svelte', () => ({ coves: () => api }))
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
// Positioning is outside these tests; the stand-in renders the trigger and the
// items open, so a test can see both and press an item.
vi.mock(
  '$lib/ui/kit/popover/Menu.svelte',
  () => import('./fixtures/OpenMenu.svelte'),
)
vi.mock('svelte/transition', async (importOriginal) => ({
  ...(await importOriginal<typeof import('svelte/transition')>()),
  fly: () => ({ duration: 0 }),
  fade: () => ({ duration: 0 }),
  slide: () => ({ duration: 0 }),
  scale: () => ({ duration: 0 }),
}))

const session = (generation: string) =>
  ({
    authenticated: true,
    activeAccountId: 'did:plc:abcdefghijklmnopqrstuvwx',
    sessionGeneration: generation,
    account: {
      id: 'did:plc:abcdefghijklmnopqrstuvwx',
      did: 'did:plc:abcdefghijklmnopqrstuvwx',
      handle: 'alice.test',
      instance: 'http://localhost:8081',
    },
  }) as ServerSession

const postRef = {
  uri: 'at://did:plc:author/social.coves.community.post/one' as AtUri,
  cid: 'bafypost' as CID,
}

const postStats = (score: number): PostStats => ({
  upvotes: score,
  downvotes: 0,
  score,
  commentCount: 0,
})
const postViewer: PostViewerState = { saved: false }

let client: typeof import('svelte')
let profile: (typeof import('$lib/app/state/auth.svelte'))['profile']
let signInPrompt: (typeof import('./sign-in-prompt.svelte'))['signInPrompt']
let modals: (typeof import('$lib/feature/moderation/moderation.svelte'))['modals']
let toasts: (typeof import('$lib/ui/kit/toast/toasts'))['toasts']
let target: HTMLDivElement
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined
// Retired generations never authenticate again, so each test logs in fresh.
let generationSequence = 0

beforeEach(async () => {
  localStorage.clear()
  // jsdom has no layout engine; the comment sort Select measures its label.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  for (const write of Object.values(api)) write.mockClear()
  client = await import('svelte')
  profile = (await import('$lib/app/state/auth.svelte')).profile
  signInPrompt = (await import('./sign-in-prompt.svelte')).signInPrompt
  signInPrompt.open = false
  modals = (await import('$lib/feature/moderation/moderation.svelte')).modals
  modals.reporting = { open: false, item: undefined }
  toasts = (await import('$lib/ui/kit/toast/toasts')).toasts
  toasts.set([])
  const { loadTranslations, locale } = await import('$lib/app/state/i18n')
  await loadTranslations('en')
  locale.set('en')
  target = document.createElement('div')
  document.body.appendChild(target)
})

afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  const { resetSubscriptionState } =
    await import('$lib/feature/community/subscription.svelte')
  resetSubscriptionState()
  const { resetUserBlockingState } =
    await import('$lib/feature/user/blocking.svelte')
  resetUserBlockingState()
  const { resetCommunityBlockingState } =
    await import('$lib/feature/community/blocking.svelte')
  resetCommunityBlockingState()
  vi.unstubAllGlobals()
})

function signInAsGuest(): void {
  profile.syncFromServer(undefined)
  client.flushSync()
}

function expireSession(): void {
  const generation = `gate-generation-${++generationSequence}`
  profile.syncFromServer(session(generation), {
    sessionGeneration: generation,
    sessionExpired: false,
  })
  profile.expireSession(generation)
  client.flushSync()
}

/** Lets pending promise chains and queued work run, then renders. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    client.flushSync()
  }
}

async function mountCommentFormAndSubmit(): Promise<void> {
  const CommentForm = (await import('$lib/feature/comment/CommentForm.svelte'))
    .default
  mounted = client.mount(CommentForm, {
    target,
    intro: false,
    props: { postRef },
  })
  client.flushSync()
  const form = target.querySelector('form')
  const textarea = form?.querySelector('textarea')
  expect(textarea, 'comment form shown').toBeTruthy()
  if (!form || !textarea) return
  textarea.value = 'A reply worth keeping'
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
  client.flushSync()
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  await settle()
}

describe('guest comment submit', () => {
  it('opens the sign-in prompt instead of creating the comment', async () => {
    signInAsGuest()

    await mountCommentFormAndSubmit()

    expect(signInPrompt.open).toBe(true)
    expect(api.createComment).not.toHaveBeenCalled()
    expect(get(toasts)).toEqual([])
  })
})

/** The control a reader would name `name`: by aria-label, title or text. */
function control(
  name: string,
  scope: ParentNode = target,
): HTMLElement | undefined {
  return [...scope.querySelectorAll<HTMLElement>('a, button')].find(
    (element) =>
      element.getAttribute('aria-label') === name ||
      element.getAttribute('title') === name ||
      element.textContent?.trim() === name,
  )
}

/**
 * The names of the items in the open "…" menu. A menu body mounted on its own
 * has no `role="menu"` wrapper, so every control in the target is an item.
 */
function menuItems(): string[] {
  const scope = target.querySelector('[role="menu"]') ?? target
  return [...scope.querySelectorAll<HTMLElement>('a, button')].map(
    (element) => element.textContent?.trim() ?? '',
  )
}

const community: CommunityRef = {
  did: 'did:plc:community' as DID,
  handle: 'community.test' as Handle,
  name: 'community',
}

const post: PostView = {
  ...postRef,
  rkey: 'one',
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  community,
  indexedAt: '2026-09-01T00:00:00Z',
  createdAt: '2026-09-01T00:00:00Z',
  stats: { upvotes: 0, downvotes: 0, score: 0, commentCount: 1 },
  viewer: postViewer,
  record: {
    $type: 'social.coves.community.post',
    author: 'did:plc:author' as DID,
    community: 'did:plc:community' as DID,
    title: 'A post',
    content: 'Post body',
    createdAt: '2026-09-01T00:00:00Z',
  },
}

const comment: CommentView = {
  uri: 'at://did:plc:author/social.coves.community.comment/parent' as AtUri,
  cid: 'bafycomment' as CID,
  author: { did: 'did:plc:author' as DID, handle: 'author.test' as Handle },
  createdAt: '2026-09-01T00:00:00Z',
  indexedAt: '2026-09-01T00:00:00Z',
  post: postRef,
  parent: postRef,
  stats: { upvotes: 0, downvotes: 0, score: 0, replyCount: 0 },
  record: {
    $type: 'social.coves.community.comment',
    content: 'Existing comment',
    reply: { root: postRef, parent: postRef },
    createdAt: '2026-09-01T00:00:00Z',
  },
}

/** Moderator tokens a stale or misrouted view could still carry for a guest. */
const moderatorViewer: Pick<
  PostViewerState,
  'moderation' | 'communityModeration'
> = {
  moderation: ['remove', 'label'],
  communityModeration: ['remove', 'label', 'ban-author'],
}

async function mountPostMenu(menuPost: PostView = post): Promise<void> {
  const PostActionsMenu = (
    await import('$lib/feature/post/actions/PostActionsMenu.svelte')
  ).default
  mounted = client.mount(PostActionsMenu, {
    target,
    intro: false,
    props: { post: menuPost },
  })
  client.flushSync()
}

async function pressItem(name: string): Promise<void> {
  const item = control(name)
  expect(item, `${name} shown`).toBeTruthy()
  item?.click()
  await settle()
}

describe('guest comment composer', () => {
  it('offers Add a comment, which opens the sign-in prompt and no composer', async () => {
    signInAsGuest()
    const Provider = (
      await import('$lib/feature/comment/CommentProvider.test-harness.svelte')
    ).default
    mounted = client.mount(Provider, {
      target,
      intro: false,
      props: { initialPost: post, initialComments: [] },
    })
    client.flushSync()

    await pressItem('Add a comment')

    expect(signInPrompt.open).toBe(true)
    expect(target.querySelector('textarea')).toBeNull()
  })
})

describe('guest comment actions', () => {
  async function mountComment(
    initialComment: CommentView = comment,
  ): Promise<void> {
    const Comment = (
      await import('$lib/feature/comment/Comment.test-harness.svelte')
    ).default
    mounted = client.mount(Comment, {
      target,
      intro: false,
      props: { initialComment, postRef },
    })
    client.flushSync()
  }

  it('enables Reply, which opens the sign-in prompt and no composer', async () => {
    signInAsGuest()
    await mountComment()
    const reply = control('Reply')

    expect(reply, 'Reply shown').toBeInstanceOf(HTMLButtonElement)
    expect((reply as HTMLButtonElement | undefined)?.disabled).toBe(false)
    reply?.click()
    await settle()

    expect(signInPrompt.open).toBe(true)
    expect(target.querySelector('textarea')).toBeNull()
  })

  it('offers Report in the menu, which opens the sign-in prompt and not the report form', async () => {
    signInAsGuest()
    await mountComment()

    await pressItem('Report')

    expect(signInPrompt.open).toBe(true)
    expect(modals.reporting.open).toBe(false)
  })

  it('hides moderator actions even when the comment carries moderator tokens', async () => {
    signInAsGuest()
    await mountComment({ ...comment, viewer: { ...moderatorViewer } })

    expect(control('Report'), 'Report shown').toBeTruthy()
    for (const item of [
      'Remove',
      'Restore',
      'Mark NSFW',
      'Remove NSFW label',
      'Ban author',
    ])
      expect(control(item), `${item} hidden`).toBeUndefined()
  })
})

describe('guest post menu', () => {
  it('lists blocking and reporting, without crosspost or delete', async () => {
    signInAsGuest()

    await mountPostMenu()

    expect(menuItems()).toEqual([
      'Block account',
      'Block community',
      'Report post',
    ])
  })

  it('hides moderator actions even when the post carries moderator tokens', async () => {
    signInAsGuest()

    await mountPostMenu({
      ...post,
      viewer: { ...postViewer, ...moderatorViewer },
    })

    expect(menuItems()).toEqual([
      'Block account',
      'Block community',
      'Report post',
    ])
  })

  it.each([
    { item: 'Block account', writes: ['blockUser'] as const },
    { item: 'Block community', writes: ['blockCommunity'] as const },
    { item: 'Report post', writes: [] as const },
  ])(
    '$item opens the sign-in prompt and nothing else',
    async ({ item, writes }) => {
      signInAsGuest()
      await mountPostMenu()

      await pressItem(item)

      expect(signInPrompt.open).toBe(true)
      for (const write of writes) expect(api[write]).not.toHaveBeenCalled()
      expect(modals.reporting.open).toBe(false)
      expect(get(toasts)).toEqual([])
    },
  )
})

describe('guest subscribe', () => {
  const subscribable = {
    did: 'did:plc:community' as DID,
    name: 'community',
  }

  /** Leaves an optimistic subscription behind, as a signed-in reader would. */
  async function subscribeInEarlierSession(settles: boolean): Promise<void> {
    const generation = `subscribe-generation-${++generationSequence}`
    profile.syncFromServer(session(generation), {
      sessionGeneration: generation,
      sessionExpired: false,
    })
    client.flushSync()
    const { isSubscribed, isSubscriptionPending, toggleSubscription } =
      await import('$lib/feature/community/subscription.svelte')
    const request = toggleSubscription(subscribable, {
      subscribe: () => (settles ? Promise.resolve() : new Promise(() => {})),
      unsubscribe: () => Promise.resolve(),
    })
    if (settles) await request
    expect(isSubscribed(subscribable), 'precondition: subscribed').toBe(true)
    expect(isSubscriptionPending(subscribable), 'precondition: pending').toBe(
      !settles,
    )
  }

  it.each([
    { state: 'no earlier', variant: 'header', earlier: undefined },
    { state: 'no earlier', variant: 'card', earlier: undefined },
    { state: 'no earlier', variant: 'row', earlier: undefined },
    { state: 'no earlier', variant: 'tile', earlier: undefined },
    { state: 'a pending earlier', variant: 'header', earlier: 'pending' },
    { state: 'a subscribed earlier', variant: 'header', earlier: 'subscribed' },
  ] as const)(
    '$variant with $state subscription offers Subscribe, which opens the sign-in prompt',
    async ({ variant, earlier }) => {
      if (earlier) await subscribeInEarlierSession(earlier === 'subscribed')
      signInAsGuest()
      const SubscribeButton = (
        await import('$lib/feature/community/SubscribeButton.svelte')
      ).default
      mounted = client.mount(SubscribeButton, {
        target,
        intro: false,
        props: { community: subscribable, variant },
      })
      client.flushSync()
      const subscribe = target.querySelector<HTMLButtonElement>('button')

      expect(subscribe?.disabled).toBe(false)
      expect(subscribe?.textContent?.trim()).toBe('Subscribe')
      subscribe?.click()
      await settle()

      expect(signInPrompt.open).toBe(true)
      expect(api.subscribe).not.toHaveBeenCalled()
      expect(api.unsubscribe).not.toHaveBeenCalled()
      expect(get(toasts)).toEqual([])
    },
  )
})

describe('guest profile actions', () => {
  it("offers Block user on another reader's profile, which opens the sign-in prompt", async () => {
    signInAsGuest()
    const UserActions = (
      await import('../../../routes/profile/[handle=actor]/UserActions.svelte')
    ).default
    mounted = client.mount(UserActions, {
      target,
      intro: false,
      props: {
        profile: {
          did: 'did:plc:subject',
          handle: 'subject.test',
        } as ProfileViewDetailed,
      },
    })
    client.flushSync()

    expect(control('More actions'), 'More actions shown').toBeTruthy()
    await pressItem('Block user')

    expect(signInPrompt.open).toBe(true)
    expect(api.blockUser).not.toHaveBeenCalled()
    expect(get(toasts)).toEqual([])
  })
})

describe('guest community menu', () => {
  const detailedCommunity: CommunityViewDetailed = {
    ...community,
    subscriberCount: 12,
    memberCount: 3,
    postCount: 40,
    createdAt: '2026-10-01T00:00:00Z',
    allowExternalDiscovery: true,
  }

  it.each([
    {
      surface: 'community header',
      mountSurface: async () => {
        const CommunityHeader = (
          await import('$lib/feature/community/CommunityHeader.svelte')
        ).default
        mounted = client.mount(CommunityHeader, {
          target,
          intro: false,
          props: { community: detailedCommunity },
        })
      },
    },
    {
      surface: 'community card without viewer state',
      mountSurface: async () => {
        const CommunityCard = (
          await import('$lib/feature/community/CommunityCard.svelte')
        ).default
        mounted = client.mount(CommunityCard, {
          target,
          intro: false,
          props: { community: detailedCommunity },
        })
      },
    },
  ])(
    '$surface offers Block, which opens the sign-in prompt',
    async ({ mountSurface }) => {
      signInAsGuest()
      await mountSurface()
      client.flushSync()

      expect(control('More actions'), 'More actions shown').toBeTruthy()
      await pressItem('Block')

      expect(signInPrompt.open).toBe(true)
      expect(api.blockCommunity).not.toHaveBeenCalled()
      expect(get(toasts)).toEqual([])
    },
  )

  // The post page sidebar passes the post's bare CommunityRef. A signed-in
  // reader gets no menu there, so a guest who signed in from it would lose it.
  it('post sidebar card with a bare community offers no More actions', async () => {
    signInAsGuest()
    const CommunityCard = (
      await import('$lib/feature/community/CommunityCard.svelte')
    ).default
    mounted = client.mount(CommunityCard, {
      target,
      intro: false,
      props: { community },
    })
    client.flushSync()

    expect(control('More actions')).toBeUndefined()
    expect(control('Block')).toBeUndefined()
  })
})

function signIn(): void {
  const generation = `signed-in-generation-${++generationSequence}`
  profile.syncFromServer(session(generation), {
    sessionGeneration: generation,
    sessionExpired: false,
  })
  client.flushSync()
}

describe('signed-in community menu without block state', () => {
  const hydratedWithoutViewer: CommunityViewDetailed = {
    ...community,
    subscriberCount: 12,
    memberCount: 3,
    postCount: 40,
    createdAt: '2026-10-01T00:00:00Z',
    allowExternalDiscovery: true,
  }

  async function mountCard(
    shown: CommunityRef | CommunityViewDetailed,
  ): Promise<void> {
    const CommunityCard = (
      await import('$lib/feature/community/CommunityCard.svelte')
    ).default
    mounted = client.mount(CommunityCard, {
      target,
      intro: false,
      props: { community: shown },
    })
  }

  it.each([
    {
      surface: 'community header',
      mountSurface: async () => {
        const CommunityHeader = (
          await import('$lib/feature/community/CommunityHeader.svelte')
        ).default
        mounted = client.mount(CommunityHeader, {
          target,
          intro: false,
          props: { community: hydratedWithoutViewer },
        })
      },
    },
    {
      surface: 'community card',
      mountSurface: () => mountCard(hydratedWithoutViewer),
    },
    {
      surface: 'post sidebar card with a bare community',
      mountSurface: () => mountCard(community),
    },
  ])(
    '$surface offers no More actions to a non-admin',
    async ({ mountSurface }) => {
      signIn()
      expect(profile.isAuthenticated, 'precondition: signed in').toBe(true)
      expect(profile.isAdmin, 'precondition: not an admin').toBe(false)
      await mountSurface()
      client.flushSync()

      expect(control('More actions')).toBeUndefined()
    },
  )
})

interface ExpiredRow {
  control: string
  pressControl: () => Promise<void>
  writes: (keyof typeof api)[]
}

const expiredRows: ExpiredRow[] = [
  {
    control: 'post vote',
    writes: ['createVote', 'deleteVote'],
    pressControl: async () => {
      const VoteButton = (await import('$lib/feature/vote/VoteButton.svelte'))
        .default
      mounted = client.mount(VoteButton, {
        target,
        intro: false,
        props: {
          uri: postRef.uri,
          cid: postRef.cid,
          stats: postStats(1),
          viewer: postViewer,
          emptyStats: postStats(0),
          emptyViewer: postViewer,
          variant: 'post',
        },
      })
      client.flushSync()
      const upvote = target.querySelector<HTMLButtonElement>('button')
      expect(upvote, 'upvote control shown').toBeTruthy()
      upvote?.click()
      await settle()
    },
  },
  {
    control: 'comment submit',
    writes: ['createComment'],
    pressControl: mountCommentFormAndSubmit,
  },
  {
    control: 'community subscribe',
    writes: ['subscribe', 'unsubscribe'],
    pressControl: async () => {
      const SubscribeButton = (
        await import('$lib/feature/community/SubscribeButton.svelte')
      ).default
      mounted = client.mount(SubscribeButton, {
        target,
        intro: false,
        props: {
          community: {
            did: 'did:plc:community' as DID,
            name: 'community',
            viewer: {} satisfies CommunityViewerState,
          },
          variant: 'header',
        },
      })
      client.flushSync()
      const subscribe = target.querySelector<HTMLButtonElement>('button')
      expect(subscribe, 'subscribe control shown').toBeTruthy()
      subscribe?.click()
      await settle()
    },
  },
  {
    control: 'post menu report',
    writes: [],
    pressControl: async () => {
      await mountPostMenu()
      await pressItem('Report post')
    },
  },
]

describe('expired session', () => {
  it('disables comment Reply', async () => {
    expireSession()
    const Comment = (
      await import('$lib/feature/comment/Comment.test-harness.svelte')
    ).default
    mounted = client.mount(Comment, {
      target,
      intro: false,
      props: { initialComment: comment, postRef },
    })
    client.flushSync()
    const reply = control('Reply')

    expect(reply, 'Reply shown').toBeInstanceOf(HTMLButtonElement)
    expect((reply as HTMLButtonElement | undefined)?.disabled).toBe(true)
  })

  it.each(expiredRows)(
    '$control leaves the prompt closed, writes nothing and shows no toast',
    async ({ pressControl, writes }) => {
      expireSession()
      expect(profile.sessionExpired, 'precondition: session expired').toBe(true)

      await pressControl()

      expect(signInPrompt.open).toBe(false)
      for (const write of writes) expect(api[write]).not.toHaveBeenCalled()
      expect(modals.reporting.open).toBe(false)
      expect(get(toasts)).toEqual([])
    },
  )
})

describe('expired session with the recovery banner dismissed', () => {
  let bannerTarget: HTMLDivElement
  let banner: ReturnType<(typeof import('svelte'))['mount']> | undefined

  afterEach(async () => {
    if (banner) await client.unmount(banner, { outro: false })
    banner = undefined
    bannerTarget.remove()
  })

  it.each(expiredRows)(
    '$control shows the recovery banner again and leaves the prompt closed',
    async ({ pressControl, writes }) => {
      bannerTarget = document.createElement('div')
      document.body.appendChild(bannerTarget)
      const SessionRecovery = (
        await import('$lib/feature/shell/SessionRecovery.svelte')
      ).default
      banner = client.mount(SessionRecovery, {
        target: bannerTarget,
        intro: false,
      })
      expireSession()
      profile.dismissSessionExpiration()
      client.flushSync()
      expect(
        bannerTarget.querySelector('[role="alert"]'),
        'precondition: banner dismissed',
      ).toBeNull()

      await pressControl()

      expect(profile.sessionExpirationDismissed).toBe(false)
      expect(bannerTarget.querySelector('[role="alert"]')).not.toBeNull()
      expect(signInPrompt.open).toBe(false)
      for (const write of writes) expect(api[write]).not.toHaveBeenCalled()
      expect(get(toasts)).toEqual([])
    },
  )
})

describe('expired session keeps last-known state', () => {
  it.each([
    {
      surface: 'subscribed community header',
      expected: 'Subscribed',
      mountSurface: async () => {
        const SubscribeButton = (
          await import('$lib/feature/community/SubscribeButton.svelte')
        ).default
        mounted = client.mount(SubscribeButton, {
          target,
          intro: false,
          props: {
            community: {
              did: 'did:plc:community' as DID,
              name: 'community',
              viewer: { subscribed: true } satisfies CommunityViewerState,
            },
            variant: 'header',
          },
        })
      },
      shown: () => target.querySelector('button')?.textContent?.trim(),
    },
    {
      surface: 'blocked user profile menu',
      expected: 'Unblock user',
      mountSurface: async () => {
        const UserActions = (
          await import('../../../routes/profile/[handle=actor]/UserActions.svelte')
        ).default
        mounted = client.mount(UserActions, {
          target,
          intro: false,
          props: {
            profile: {
              did: 'did:plc:subject',
              handle: 'subject.test',
              viewer: {
                blocking:
                  'at://did:plc:abcdefghijklmnopqrstuvwx/app.bsky.graph.block/one' as AtUri,
              },
            } as ProfileViewDetailed,
          },
        })
      },
      shown: () => menuItems().find((item) => item.endsWith('user')),
    },
  ])('$surface shows $expected', async ({ mountSurface, shown, expected }) => {
    expireSession()

    await mountSurface()
    client.flushSync()

    expect(shown()).toBe(expected)
  })
})
