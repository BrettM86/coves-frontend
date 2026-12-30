// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AtUri,
  CID,
  ModerationActionView,
  ModerationAdminActionView,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import type { ModlogNames } from './names'

vi.mock('$app/environment', () => ({
  browser: true,
  building: false,
  dev: true,
  version: 'test',
}))
vi.mock('$env/dynamic/public', () => ({ env: {} }))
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
const api = vi.hoisted(() => ({ getComments: vi.fn() }))
const logWarn = vi.hoisted(() => vi.fn())
vi.mock('$lib/app/util/log', () => ({
  log: { warn: logWarn, error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))
vi.mock('$lib/api/client.svelte', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  coves: () => api,
}))

import { settings } from '$lib/app/state/settings.svelte'
import { feeds } from '$lib/feature/feeds/feed.svelte'
import ModlogEntry from './ModlogEntry.svelte'
import type { ModlogRestoreTarget } from './restore-target'

let target: HTMLDivElement
let client: typeof import('svelte')
let mounted: ReturnType<(typeof import('svelte'))['mount']> | undefined

beforeEach(async () => {
  navigation.invalidateAll.mockClear()
  logWarn.mockClear()
  feeds.clear()
  moderation.openAdminAction.mockReset()
  api.getComments.mockReset()
  client = await import('svelte')
  target = document.createElement('div')
  document.body.appendChild(target)
})
afterEach(async () => {
  if (mounted) await client.unmount(mounted, { outro: false })
  mounted = undefined
  target.remove()
  vi.useRealTimers()
})

async function mountEntry(
  action: ModerationActionView,
  names?: ModlogNames,
  admin?: Omit<ModerationAdminActionView, 'action'>,
  restoreTarget?: ModlogRestoreTarget,
) {
  if (mounted) await client.unmount(mounted, { outro: false })
  target.replaceChildren()
  mounted = client.mount(ModlogEntry, {
    target,
    props: {
      action,
      names,
      ...(admin === undefined ? {} : { admin }),
      ...(restoreTarget === undefined ? {} : { restoreTarget }),
    },
  })
  client.flushSync()
}

/** The entry's visible text with whitespace runs collapsed. */
function entryText(): string {
  return (target.textContent ?? '').replace(/\s+/g, ' ')
}

/** Subject and thread links; the actor's profile link is asserted separately. */
function hrefs(): (string | null)[] {
  return [...target.querySelectorAll('a')]
    .map((link) => link.getAttribute('href'))
    .filter((href) => !href?.startsWith('/profile/'))
}

/** The element that renders the actor's name in the actor-verb line. */
function actorNameElement(name: string): Element | undefined {
  return [...target.querySelectorAll('p *')].find(
    (element) => element.textContent?.trim() === name,
  )
}

function restoreButton(): HTMLButtonElement | undefined {
  return [...target.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Restore',
  )
}

describe('moderation log entry', () => {
  const baseAction: ModerationActionView = {
    ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-2' },
    action: 'remove',
    authorityDid: 'did:web:coves.test' as DID,
    scope: { kind: 'instance' },
    origin: 'local',
    createdAt: '2026-10-08T09:00:00.000Z',
  }
  const actor = { did: 'did:plc:a' as DID }
  const post = {
    uri: 'at://did:plc:a/social.coves.community.postv2/r1' as AtUri,
    communityDid: 'did:plc:c' as DID,
  }
  const comment = {
    uri: 'at://did:plc:a/social.coves.community.comment/r1' as AtUri,
    communityDid: 'did:plc:c' as DID,
  }
  const resolvedNames: ModlogNames = {
    actorHandles: { 'did:plc:a': 'alice.test' },
    communityNames: { 'did:plc:c': 'Gardening' },
  }

  it.each([
    { action: 'ban-server', verb: 'banned a server' },
    { action: 'unban-server', verb: 'lifted a server ban' },
  ])(
    'shows a hostname without a server type only on an admin $action entry',
    async ({ action: actionName, verb }) => {
      const action = {
        ...baseAction,
        action: actionName,
        server: { hostname: 'pds.example' },
      }
      await mountEntry(action, resolvedNames, { actorDid: actor.did })
      expect(entryText()).toContain(`@alice.test ${verb}`)
      expect(entryText()).toContain('pds.example')
      expect(entryText()).not.toContain('atProto PDS')
      expect(entryText()).not.toContain('ActivityPub origin')
      expect(entryText()).not.toContain('undefined')
      await mountEntry(action)
      expect(entryText()).not.toContain('pds.example')
    },
  )

  it.each([
    {
      caseName: 'post and actor with resolved names',
      action: { ...baseAction, actor, subject: post },
      names: resolvedNames,
      line: '@alice.test removed a post',
      community: 'Gardening',
      kind: 'Post',
      href: '/c/did:plc:c/post/did:plc:a/r1',
    },
    {
      caseName: 'comment with resolved community',
      action: { ...baseAction, actor, subject: comment },
      names: resolvedNames,
      line: '@alice.test removed a comment',
      community: 'Gardening',
      kind: 'Comment',
      href: null,
    },
    {
      caseName: 'unresolved names without a names prop',
      action: { ...baseAction, actor, subject: post },
      names: undefined,
      line: 'did:plc:a removed a post',
      community: 'did:plc:c',
      kind: 'Post',
      href: '/c/did:plc:c/post/did:plc:a/r1',
    },
    {
      caseName: 'names map without the actor or community DIDs',
      action: { ...baseAction, actor, subject: post },
      names: { actorHandles: {}, communityNames: {} },
      line: 'did:plc:a removed a post',
      community: 'did:plc:c',
      kind: 'Post',
      href: '/c/did:plc:c/post/did:plc:a/r1',
    },
    {
      caseName: 'other collection with resolved community',
      action: {
        ...baseAction,
        actor,
        subject: {
          uri: 'at://did:plc:a/social.coves.community.poll/r1' as AtUri,
          communityDid: 'did:plc:c' as DID,
        },
      },
      names: resolvedNames,
      line: null,
      community: 'Gardening',
      kind: 'Content',
      href: null,
    },
    {
      caseName: 'post without a community',
      action: {
        ...baseAction,
        actor,
        subject: {
          uri: 'at://did:plc:a/social.coves.community.postv2/r1' as AtUri,
        },
      },
      names: resolvedNames,
      line: '@alice.test removed a post',
      community: null,
      kind: 'Post',
      href: null,
    },
    {
      caseName: 'action without an actor',
      action: { ...baseAction, subject: post },
      names: resolvedNames,
      line: 'Server admin removed a post',
      community: 'Gardening',
      kind: 'Post',
      href: '/c/did:plc:c/post/did:plc:a/r1',
    },
  ])(
    'C1: $caseName reads as an actor-verb line over a community and kind',
    async ({ action, names, line, community, kind, href }) => {
      await mountEntry(action, names)
      const text = entryText()
      if (line !== null) expect(text).toContain(line)
      expect(text).toContain(kind)
      expect(text).not.toContain(`${kind} in `)
      expect(text).not.toContain('undefined')
      if (line?.startsWith('did:')) expect(text).not.toContain('@')
      if (community === null) {
        expect(text).not.toContain('Gardening')
        expect(text).not.toContain('did:plc:c')
      } else {
        expect(text).toContain(community)
      }
      expect(hrefs()).toEqual(href === null ? [] : [href])
    },
  )

  it.each([
    { action: 'remove', subject: post, kind: 'post', verb: 'removed a post' },
    {
      action: 'remove',
      subject: comment,
      kind: 'comment',
      verb: 'removed a comment',
    },
    { action: 'restore', subject: post, kind: 'post', verb: 'restored a post' },
    {
      action: 'restore',
      subject: comment,
      kind: 'comment',
      verb: 'restored a comment',
    },
    {
      action: 'label',
      subject: post,
      kind: 'post',
      verb: 'marked a post NSFW',
    },
    {
      action: 'retract-label',
      subject: post,
      kind: 'post',
      verb: 'removed the NSFW label from a post',
    },
  ])(
    'C1: $action on a $kind reads "$verb"',
    async ({ action, subject, verb }) => {
      await mountEntry(
        {
          ...baseAction,
          action,
          actor,
          subject,
          ...(action === 'label' || action === 'retract-label'
            ? { labelValue: 'nsfw' }
            : {}),
        },
        resolvedNames,
      )
      expect(entryText()).toContain(`@alice.test ${verb}`)
    },
  )

  it.each([
    {
      action: 'restore',
      icon: 'lucide-rotate-ccw',
      background: 'bg-emerald-50',
    },
    {
      action: 'constructor',
      icon: 'lucide-ban',
      background: 'bg-slate-100',
    },
  ])(
    'a $action action shows the $icon icon on $background',
    async ({ action, icon, background }) => {
      await mountEntry({ ...baseAction, action, actor, subject: post })
      const rendered = target.querySelector(`svg.${icon}`)

      expect(rendered, `a rendered ${icon} icon`).not.toBeNull()
      expect(rendered?.parentElement?.classList.contains(background)).toBe(true)
    },
  )

  it.each([
    {
      caseName: 'doxing',
      reason: 'social.coves.moderation.defs#reasonDoxing',
      withheld:
        "Not shown publicly: it contained someone's personal information",
    },
    {
      caseName: 'illegal content',
      reason: 'social.coves.moderation.defs#reasonIllegalContent',
      withheld: 'Not shown publicly: removed as illegal content',
    },
    {
      caseName: 'spam',
      reason: 'social.coves.moderation.defs#reasonSpam',
      withheld: 'Not shown in the public log',
    },
    {
      caseName: 'an unrecognized reason',
      reason: 'social.coves.moderation.defs#reasonFuture',
      withheld: 'Not shown in the public log',
    },
    {
      caseName: 'no reason',
      reason: undefined,
      withheld: 'Not shown in the public log',
    },
  ])(
    'C1: an absent public subject withheld for $caseName shows its per-reason text',
    async ({ reason, withheld }) => {
      await mountEntry(
        { ...baseAction, actor, ...(reason === undefined ? {} : { reason }) },
        resolvedNames,
      )
      const text = entryText()
      expect(text).toContain('@alice.test')
      expect(text).toContain(withheld)
      for (const other of [
        "Not shown publicly: it contained someone's personal information",
        'Not shown publicly: removed as illegal content',
        'Not shown in the public log',
      ]) {
        if (other !== withheld) expect(text).not.toContain(other)
      }
      expect(text).not.toContain('Content not shown for this reason')
      expect(text).not.toContain('Subject hidden')
      expect(text).not.toContain('Gardening')
      expect(text).not.toContain('did:plc:c')
      expect(hrefs()).toEqual([])
    },
  )

  it('C1 guard: an absent public subject with snapshot text shows the preview and no withheld text', async () => {
    await mountEntry(
      {
        ...baseAction,
        actor,
        reason: 'social.coves.moderation.defs#reasonDoxing',
        contentSnapshot: {
          text: 'snapshot body',
          capturedCid: 'bafysnapshot0' as CID,
        },
      },
      resolvedNames,
    )
    const text = entryText()
    expect(text).toContain('snapshot body')
    expect(text).not.toContain('Not shown')
    expect(text).not.toContain('Content not shown for this reason')
  })

  it('C1: shows the known reason tag only when one is present, and never the action ID', async () => {
    await mountEntry(
      {
        ...baseAction,
        actor,
        subject: post,
        reason: 'social.coves.moderation.defs#reasonSpam',
      },
      resolvedNames,
    )
    expect(entryText()).toContain('@alice.test removed a post')
    expect(entryText()).toContain('Spam')
    expect(entryText()).not.toContain('act-2')

    await mountEntry(
      {
        ...baseAction,
        ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-3' },
        action: 'restore',
        actor,
        subject: post,
      },
      resolvedNames,
    )
    expect(entryText()).toContain('@alice.test restored a post')
    expect(entryText()).not.toContain('act-3')
    for (const reason of [
      'Spam',
      'Harassment',
      'Doxing',
      'Illegal content',
      'Rule violation',
      'Moderator discretion',
      'Other reason',
    ]) {
      expect(entryText()).not.toContain(reason)
    }
  })

  it('B4: explains which restore reverses a removal, but not an unrelated removal', async () => {
    await mountEntry({
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-4' },
      action: 'restore',
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-08T09:00:00.000Z',
      reverses: { serviceDid: 'did:web:coves.test' as DID, actionId: 'a1' },
    })
    expect(target.textContent).toContain('Reverses an earlier removal')

    await mountEntry({
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-5' },
      action: 'remove',
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-08T09:00:00.000Z',
    })
    expect(target.textContent).not.toContain('Reverses an earlier removal')

    await mountEntry({
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-7' },
      action: 'restore',
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-08T09:00:00.000Z',
      subject: post,
    })
    expect(entryText()).toContain('restored a post')
    expect(target.textContent).not.toContain('Reverses an earlier removal')
  })

  it('B4: explains that a reversing retract-label reverses a label, not a removal', async () => {
    await mountEntry({
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-8' },
      action: 'retract-label',
      labelValue: 'nsfw',
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-08T09:00:00.000Z',
      reverses: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l1' },
    })
    expect(target.textContent).toContain('Reverses an earlier NSFW label')
    expect(target.textContent).not.toContain('Reverses an earlier removal')

    await mountEntry({
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-9' },
      action: 'restore',
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-08T09:00:00.000Z',
      reverses: { serviceDid: 'did:web:coves.test' as DID, actionId: 'a1' },
    })
    expect(target.textContent).toContain('Reverses an earlier removal')
    expect(target.textContent).not.toContain('Reverses an earlier NSFW label')
  })

  it('B5: renders an accessible relative time with the original ISO datetime and absolute title', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-08T12:00:00.000Z'))
    await mountEntry({
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-6' },
      action: 'remove',
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-08T09:00:00.000Z',
    })
    const time = target.querySelector('time')
    expect(time).not.toBeNull()
    expect(time?.getAttribute('datetime')).toBe('2026-10-08T09:00:00.000Z')
    const absolute = new Date('2026-10-08T09:00:00.000Z').toLocaleString()
    expect(time?.getAttribute('title')).toBe(absolute)
    expect(time?.getAttribute('tabindex')).toBe('0')
    expect(time?.textContent).toContain('3')
    expect(time?.textContent).toContain('ago')
    expect(time?.textContent).not.toBe(absolute)
  })

  it('B5: follows the absolute-dates setting', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-08T12:00:00.000Z'))
    const previous = settings.absoluteDates
    settings.absoluteDates = true
    try {
      await mountEntry({
        ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-8' },
        action: 'remove',
        authorityDid: 'did:web:coves.test' as DID,
        scope: { kind: 'instance' },
        origin: 'local',
        createdAt: '2026-10-08T09:00:00.000Z',
      })
      const time = target.querySelector('time')
      expect(time).not.toBeNull()
      expect(time?.textContent).not.toContain('ago')
    } finally {
      settings.absoluteDates = previous
    }
  })

  it('B5: exposes the absolute time to keyboard focus and assistive tech', async () => {
    await mountEntry({
      ref: { serviceDid: 'did:web:coves.test' as DID, actionId: 'act-9' },
      action: 'remove',
      authorityDid: 'did:web:coves.test' as DID,
      scope: { kind: 'instance' },
      origin: 'local',
      createdAt: '2026-10-08T09:00:00.000Z',
    })
    const time = target.querySelector('time')
    expect(time).not.toBeNull()
    time?.focus()
    expect(document.activeElement).toBe(time)
    const describedBy = time?.getAttribute('aria-describedby')
    expect(describedBy).toBeTruthy()
    const description = describedBy
      ? document.getElementById(describedBy)
      : null
    expect(description).not.toBeNull()
    expect(description?.textContent).toContain(
      new Date('2026-10-08T09:00:00.000Z').toLocaleString(),
    )
  })

  it.each([
    {
      caseName: 'an actor with a known handle',
      action: { ...baseAction, actor, subject: post },
      names: resolvedNames,
      name: '@alice.test',
      href: '/profile/alice.test',
    },
    {
      caseName: 'an actor known only by DID',
      action: { ...baseAction, actor, subject: post },
      names: { actorHandles: {}, communityNames: {} },
      name: 'did:plc:a',
      href: '/profile/did:plc:a',
    },
  ])(
    "links $caseName to the actor's profile like a post mention",
    async ({ action, names, name, href }) => {
      await mountEntry(action, names)
      const link = actorNameElement(name)?.closest('a')

      expect(link?.getAttribute('href')).toBe(href)
      expect(link?.classList.contains('text-link')).toBe(true)
      expect(link?.classList.contains('hover:underline')).toBe(true)
    },
  )

  it('leaves the Server admin fallback name unlinked', async () => {
    await mountEntry({ ...baseAction, subject: post }, resolvedNames)
    const name = actorNameElement('Server admin')

    expect(name).toBeDefined()
    expect(name?.closest('a')).toBeNull()
    expect(
      [...target.querySelectorAll('a')].map((link) =>
        link.getAttribute('href'),
      ),
    ).toEqual(['/c/did:plc:c/post/did:plc:a/r1'])
  })

  it("names and links the community when a community's removal takes effect", async () => {
    await mountEntry(
      {
        ...baseAction,
        action: 'apply-removal',
        origin: 'inherited',
        authorityDid: 'did:plc:c' as DID,
        scope: { kind: 'community', communityDid: 'did:plc:c' as DID },
        actor: { did: 'did:plc:c' as DID },
        subject: comment,
      },
      resolvedNames,
    )

    expect(entryText()).toContain('Gardening removed a comment')
    expect(entryText()).not.toContain('did:plc:c')
    expect(
      actorNameElement('Gardening')?.closest('a')?.getAttribute('href'),
    ).toBe('/c/did:plc:c')
  })

  it('names no actor on a system apply-removal after a comment moved', async () => {
    await mountEntry(
      {
        ...baseAction,
        action: 'apply-removal',
        reason: 'social.coves.moderation.defs#reasonSubjectMoved',
        subject: comment,
      },
      resolvedNames,
    )

    expect(entryText()).not.toContain('Server admin')
    expect(entryText()).toContain('Moved between communities')
  })

  it('B5: names no actor on a system community retract-label after a comment moved', async () => {
    await mountEntry(
      {
        ...baseAction,
        action: 'retract-label',
        labelValue: 'nsfw',
        reason: 'social.coves.moderation.defs#reasonSubjectMoved',
        authorityDid: 'did:plc:c' as DID,
        scope: { kind: 'community', communityDid: 'did:plc:c' as DID },
        subject: comment,
      },
      resolvedNames,
    )

    expect(
      (target.querySelector('p')?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim(),
    ).toBe("A community's NSFW label on a comment stopped applying")
    expect(entryText()).not.toContain('Server admin')
  })

  describe('admin details', () => {
    it.each<{ caseName: string; names: ModlogNames; expected: string }>([
      {
        caseName: 'resolved admin actor DID',
        names: {
          actorHandles: { 'did:plc:admin1': 'admin.test' },
          communityNames: {},
        },
        expected: '@admin.test',
      },
      {
        caseName: 'failed admin actor lookup falls back to DID',
        names: { actorHandles: {}, communityNames: {} },
        expected: 'did:plc:admin1',
      },
    ])('C16-B1: $caseName', async ({ names, expected }) => {
      await mountEntry(baseAction, names, { actorDid: 'did:plc:admin1' as DID })
      expect(target.textContent).toContain(expected)
      if (expected === 'did:plc:admin1') {
        expect(target.textContent).not.toContain('@admin')
      }
    })

    it('C16-B1: shows the acting admin rather than the public actor', async () => {
      await mountEntry(
        { ...baseAction, actor: { did: 'did:plc:public' as DID } },
        {
          actorHandles: {
            'did:plc:public': 'public.test',
            'did:plc:admin1': 'admin.test',
          },
          communityNames: {},
        },
        { actorDid: 'did:plc:admin1' as DID },
      )
      expect(target.textContent).toContain('@admin.test')
      expect(target.textContent).not.toContain('@public')
    })

    it('C16-B2: labels the private note and omits it when absent or public', async () => {
      await mountEntry(baseAction, undefined, { privateNote: 'checked twice' })
      expect(target.textContent).toContain('Private note')
      expect(target.textContent).toContain('checked twice')

      await mountEntry(baseAction, undefined, {})
      expect(target.textContent).not.toContain('Private note')
      await mountEntry(baseAction)
      expect(target.textContent).not.toContain('Private note')
    })

    it('C16-B2: displays markup-like private notes as literal text', async () => {
      await mountEntry(baseAction, undefined, {
        privateNote: '<b>x</b> **y**',
      })
      expect(target.textContent).toContain('<b>x</b> **y**')
      expect(target.querySelector('b, strong')).toBeNull()
    })

    it.each([
      { action: 'label', verb: 'marked a post NSFW', reverses: undefined },
      {
        action: 'retract-label',
        verb: 'removed the NSFW label from a post',
        reverses: { serviceDid: 'did:web:coves.test' as DID, actionId: 'l1' },
      },
    ])(
      'C16-B3: $action names the NSFW label',
      async ({ action, verb, reverses }) => {
        await mountEntry(
          {
            ...baseAction,
            action,
            labelValue: 'nsfw',
            reverses,
            subject: post,
          },
          undefined,
          {},
        )
        expect(entryText()).toContain(verb)
        expect(target.textContent).toContain('nsfw')
        expect(target.textContent).not.toContain('Reverses an earlier removal')
        if (reverses) {
          expect(target.textContent).toContain('Reverses an earlier NSFW label')
        } else {
          expect(target.textContent).not.toContain('Reverses an earlier')
        }
      },
    )

    it('C16-B4: uses a private subject only when the public subject is missing', async () => {
      const names: ModlogNames = {
        actorHandles: {},
        communityNames: {
          'did:plc:cats': 'Cats',
          'did:plc:dogs': 'Dogs',
        },
      }
      const privatePost = {
        uri: 'at://did:plc:author/social.coves.community.postv2/cat1' as AtUri,
        communityDid: 'did:plc:cats' as DID,
      }
      await mountEntry(baseAction, names, { privateSubject: privatePost })
      let text = entryText()
      expect(text).toContain('removed a post')
      expect(text).toContain('Cats')
      expect(text).not.toContain('Not shown')
      expect(hrefs()).toEqual(['/c/did:plc:cats/post/did:plc:author/cat1'])
      expect(text).toContain('Hidden from the public log')

      await mountEntry(baseAction, names, {
        privateSubject: {
          uri: 'at://did:plc:author/social.coves.community.comment/comment1' as AtUri,
          communityDid: 'did:plc:cats' as DID,
        },
      })
      text = entryText()
      expect(text).toContain('removed a comment')
      expect(text).toContain('Cats')
      expect(hrefs()).toEqual([])
      expect(text).toContain('Hidden from the public log')

      await mountEntry(
        {
          ...baseAction,
          subject: {
            uri: 'at://did:plc:author/social.coves.community.postv2/dog1' as AtUri,
            communityDid: 'did:plc:dogs' as DID,
          },
        },
        names,
        { privateSubject: privatePost },
      )
      text = entryText()
      expect(text).toContain('removed a post')
      expect(text).toContain('Dogs')
      expect(hrefs()).toEqual(['/c/did:plc:dogs/post/did:plc:author/dog1'])
      expect(text).not.toContain('Cats')
      expect(text).not.toContain('Hidden from the public log')
    })

    it("C2: names the subject's author in the admin view only", async () => {
      const names: ModlogNames = {
        actorHandles: {
          'did:plc:admin1': 'admin.test',
          'did:plc:author': 'author.test',
        },
        communityNames: { 'did:plc:c': 'Gardening' },
      }
      const authoredPost = {
        uri: 'at://did:plc:author/social.coves.community.postv2/p9' as AtUri,
        communityDid: 'did:plc:c' as DID,
      }
      await mountEntry(baseAction, names, {
        actorDid: 'did:plc:admin1' as DID,
        privateSubject: authoredPost,
      })
      expect(entryText()).toContain('@admin.test removed a post')
      expect(entryText()).toContain('Post by @author.test')

      await mountEntry({ ...baseAction, subject: authoredPost }, names)
      expect(entryText()).not.toContain('author.test')
    })

    it('C2: names the author of a public-only subject in the admin view', async () => {
      await mountEntry(
        {
          ...baseAction,
          subject: {
            uri: 'at://did:plc:author/social.coves.community.postv2/p9' as AtUri,
            communityDid: 'did:plc:c' as DID,
          },
        },
        {
          actorHandles: {
            'did:plc:admin1': 'admin.test',
            'did:plc:author': 'author.test',
          },
          communityNames: {},
        },
        { actorDid: 'did:plc:admin1' as DID },
      )
      expect(entryText()).toContain('@admin.test removed a post')
      expect(entryText()).toContain('Post by @author.test')
    })

    it('F7: names no author for a legacy community-owned post', async () => {
      const names: ModlogNames = {
        actorHandles: {
          'did:plc:admin1': 'admin.test',
          'did:plc:community': 'community.test',
        },
        communityNames: {},
      }
      await mountEntry(baseAction, names, {
        actorDid: 'did:plc:admin1' as DID,
        privateSubject: {
          uri: 'at://did:plc:community/social.coves.community.post/x' as AtUri,
        },
      })
      expect(entryText()).toContain('@admin.test removed a post')
      expect(entryText()).not.toContain('by @')
    })
  })

  describe('restore', () => {
    const removedPost = {
      uri: 'at://did:plc:author/social.coves.community.postv2/p9' as AtUri,
      communityDid: 'did:plc:c' as DID,
    }
    const removedComment = {
      uri: 'at://did:plc:author/social.coves.community.comment/c7' as AtUri,
      communityDid: 'did:plc:c' as DID,
      rootUri: 'at://did:plc:op/social.coves.community.postv2/root1' as AtUri,
    }

    function openedRequest(): {
      mode: string
      subject: unknown
      refresh: (subject: { kind: string; uri: AtUri }) => Promise<unknown>
      onSettled: (outcome: unknown) => void
    } {
      expect(moderation.openAdminAction).toHaveBeenCalled()
      return moderation.openAdminAction.mock.calls[0]?.[0]
    }

    it('C2: offers Restore only when a restore target is passed', async () => {
      await mountEntry(baseAction, resolvedNames, {
        privateSubject: removedPost,
      })
      expect(restoreButton()).toBeUndefined()

      await mountEntry(
        baseAction,
        resolvedNames,
        { privateSubject: removedPost },
        { kind: 'post', uri: removedPost.uri, actionId: 'r1' },
      )
      expect(restoreButton()).toBeInstanceOf(HTMLButtonElement)
    })

    it.each([
      {
        caseName: 'Applied',
        outcome: {
          code: 'Applied',
          item: { kind: 'unavailable', reason: 'moderated' },
          result: {},
        },
      },
      {
        caseName: 'AppliedRefreshFailed',
        outcome: { code: 'AppliedRefreshFailed', state: {}, result: {} },
      },
    ])(
      'C2: Restore opens a post restore and reloads the log once it settles ($caseName)',
      async ({ outcome }) => {
        await mountEntry(
          baseAction,
          resolvedNames,
          { privateSubject: removedPost },
          { kind: 'post', uri: removedPost.uri, actionId: 'r1' },
        )
        restoreButton()?.click()
        client.flushSync()
        const request = openedRequest()
        expect(request.mode).toBe('restore')
        expect(request.subject).toEqual({
          kind: 'post',
          uri: 'at://did:plc:author/social.coves.community.postv2/p9',
        })
        expect(navigation.invalidateAll).not.toHaveBeenCalled()
        request.onSettled(outcome)
        expect(navigation.invalidateAll).toHaveBeenCalled()
      },
    )

    it('C2: a comment restore rereads the comment through its root post', async () => {
      api.getComments.mockResolvedValue({
        comments: [
          {
            comment: {
              uri: 'at://did:plc:author/social.coves.community.comment/c7',
            },
          },
        ],
      })
      await mountEntry(
        baseAction,
        resolvedNames,
        { privateSubject: removedComment },
        {
          kind: 'comment',
          uri: removedComment.uri,
          rootUri: removedComment.rootUri,
          actionId: 'r1',
        },
      )
      restoreButton()?.click()
      client.flushSync()
      const request = openedRequest()
      expect(request.mode).toBe('restore')
      expect(request.subject).toEqual({
        kind: 'comment',
        uri: 'at://did:plc:author/social.coves.community.comment/c7',
      })
      await request.refresh({
        kind: 'comment',
        uri: 'at://did:plc:author/social.coves.community.comment/c7' as AtUri,
      })
      expect(api.getComments).toHaveBeenCalledWith(
        expect.objectContaining({
          post: 'at://did:plc:op/social.coves.community.postv2/root1',
        }),
      )
    })

    it('C2: a comment restore reloads the log once it settles', async () => {
      await mountEntry(
        baseAction,
        resolvedNames,
        { privateSubject: removedComment },
        {
          kind: 'comment',
          uri: removedComment.uri,
          rootUri: removedComment.rootUri,
          actionId: 'r1',
        },
      )
      restoreButton()?.click()
      client.flushSync()
      const request = openedRequest()
      expect(navigation.invalidateAll).not.toHaveBeenCalled()
      request.onSettled({
        code: 'Applied',
        item: { kind: 'unavailable', reason: 'moderated' },
        result: {},
      })
      expect(navigation.invalidateAll).toHaveBeenCalled()
    })

    it.each([
      {
        kind: 'post',
        target: {
          kind: 'post',
          uri: removedPost.uri,
          actionId: 'r1',
        } satisfies ModlogRestoreTarget,
      },
      {
        kind: 'comment',
        target: {
          kind: 'comment',
          uri: removedComment.uri,
          rootUri: removedComment.rootUri,
          actionId: 'r1',
        } satisfies ModlogRestoreTarget,
      },
    ])(
      'C2: a $kind restore reverses only the removal this entry records',
      async ({ target: restoreTarget }) => {
        await mountEntry(
          baseAction,
          resolvedNames,
          { privateSubject: removedPost },
          restoreTarget,
        )
        restoreButton()?.click()
        client.flushSync()
        expect(openedRequest()).toEqual(
          expect.objectContaining({ expectedActionId: 'r1' }),
        )
      },
    )

    describe('C4: pins the restore to the removed version the row shows', () => {
      const capturedCid = 'bafyremoved' as CID
      const postTarget: ModlogRestoreTarget = {
        kind: 'post',
        uri: removedPost.uri,
        actionId: 'r1',
      }
      const commentTarget: ModlogRestoreTarget = {
        kind: 'comment',
        uri: removedComment.uri,
        rootUri: removedComment.rootUri,
        actionId: 'r1',
      }

      it.each([
        { kind: 'post', restoreTarget: postTarget },
        { kind: 'comment', restoreTarget: commentTarget },
      ])(
        'a shown admin snapshot sends its capturedCid for a $kind',
        async ({ restoreTarget }) => {
          await mountEntry(
            baseAction,
            resolvedNames,
            {
              privateSubject: removedPost,
              contentSnapshot: { text: 'removed text', capturedCid },
            },
            restoreTarget,
          )
          restoreButton()?.click()
          client.flushSync()
          expect(openedRequest()).toEqual(
            expect.objectContaining({
              expectedActionId: 'r1',
              expectedCid: capturedCid,
            }),
          )
        },
      )

      it.each([
        { caseName: 'no snapshot', admin: { privateSubject: removedPost } },
        {
          caseName: 'a blank snapshot the row does not show',
          admin: {
            privateSubject: removedPost,
            contentSnapshot: { title: '  ', text: '\n', capturedCid },
          },
        },
      ])('$caseName sends no expected CID', async ({ admin }) => {
        await mountEntry(baseAction, resolvedNames, admin, postTarget)
        restoreButton()?.click()
        client.flushSync()
        expect('expectedCid' in openedRequest()).toBe(false)
      })

      it('the admin view ignores a public snapshot it does not show', async () => {
        await mountEntry(
          {
            ...baseAction,
            contentSnapshot: { text: 'public text', capturedCid },
          },
          resolvedNames,
          { privateSubject: removedPost },
          postTarget,
        )
        expect(target.textContent).not.toContain('public text')
        restoreButton()?.click()
        client.flushSync()
        expect('expectedCid' in openedRequest()).toBe(false)
      })
    })

    it('C2: a settled comment restore drops cached feeds so the thread reloads', async () => {
      feeds.set('/c/[handle=handle]/post/[owner=actor]/[rkey]', {} as never)
      await mountEntry(
        baseAction,
        resolvedNames,
        { privateSubject: removedComment },
        {
          kind: 'comment',
          uri: removedComment.uri,
          rootUri: removedComment.rootUri,
          actionId: 'r1',
        },
      )
      restoreButton()?.click()
      client.flushSync()
      openedRequest().onSettled({
        code: 'Applied',
        item: { kind: 'unavailable', reason: 'moderated' },
        result: {},
      })
      expect(feeds.size).toBe(0)
    })

    it('C2: a failed log reload is logged by error name only', async () => {
      navigation.invalidateAll.mockRejectedValueOnce(
        new TypeError('secret detail'),
      )
      await mountEntry(
        baseAction,
        resolvedNames,
        { privateSubject: removedPost },
        { kind: 'post', uri: removedPost.uri, actionId: 'r1' },
      )
      restoreButton()?.click()
      client.flushSync()
      openedRequest().onSettled({
        code: 'Applied',
        item: { kind: 'unavailable', reason: 'moderated' },
        result: {},
      })
      await vi.waitFor(() => expect(logWarn).toHaveBeenCalledTimes(1))
      expect(logWarn.mock.calls[0]).toContain('TypeError')
      expect(JSON.stringify(logWarn.mock.calls[0])).not.toContain(
        'secret detail',
      )
    })
  })

  describe('comment thread links', () => {
    const comment = {
      uri: 'at://did:plc:u/social.coves.community.comment/c1' as AtUri,
      communityDid: 'did:plc:c' as DID,
    }
    const commentWithRoot = {
      ...comment,
      rootUri: 'at://did:plc:a/social.coves.community.postv2/r1' as AtUri,
    }

    it('C17-E1: links a private comment subject to its thread and keeps the hidden marker', async () => {
      await mountEntry(baseAction, resolvedNames, {
        privateSubject: commentWithRoot,
      })
      expect(hrefs()).toEqual(['/c/did:plc:c/post/did:plc:a/r1'])
      expect(entryText()).toContain('removed a comment')
      expect(entryText()).toContain('Gardening')
      expect(entryText()).toContain('Hidden from the public log')
    })

    it.each([
      {
        id: 'C17-E2',
        caseName: 'admin entry takes the root from the private subject',
        admin: { privateSubject: commentWithRoot },
        href: '/c/did:plc:c/post/did:plc:a/r1',
      },
      {
        id: 'C17-E2 guard',
        caseName: 'public entry without a root stays unlinked',
        admin: undefined,
        href: null,
      },
    ])('$id: $caseName', async ({ admin, href }) => {
      await mountEntry(
        { ...baseAction, subject: comment },
        resolvedNames,
        admin,
      )
      expect(entryText()).toContain('removed a comment')
      expect(entryText()).toContain('Gardening')
      expect(hrefs()).toEqual(href === null ? [] : [href])
    })
  })

  describe('removed-content snapshot', () => {
    const capturedCid = 'bafysnapshot1' as CID

    it('C1: shows the snapshot inline as literal text, not in a collapsed details', async () => {
      const body = '<b>x</b> **y**\nline 2'
      await mountEntry(
        {
          ...baseAction,
          actor,
          subject: post,
          contentSnapshot: {
            title: 'Free Steam keys',
            text: body,
            linkUrl: 'javascript:alert(1)',
            capturedCid,
          },
        },
        resolvedNames,
      )
      expect(target.querySelector('details')).toBeNull()
      expect(target.textContent).not.toContain('Removed content')
      expect(target.textContent).toContain('Free Steam keys')
      expect(target.textContent).toContain(body)
      expect(target.querySelector('b, strong')).toBeNull()
      expect(hrefs()).not.toContain('javascript:alert(1)')
      expect(target.textContent).not.toContain('Not shown')
    })

    it('F10: shows the snapshot link URL as literal text beside the title and text', async () => {
      await mountEntry(
        {
          ...baseAction,
          actor,
          subject: post,
          contentSnapshot: {
            title: 'Free Steam keys',
            text: 'claim now',
            linkUrl: 'https://spam.example/x',
            capturedCid,
          },
        },
        resolvedNames,
      )
      expect(target.textContent).toContain('Free Steam keys')
      expect(target.textContent).toContain('claim now')
      expect(target.textContent).toContain('https://spam.example/x')
      expect(hrefs()).not.toContain('https://spam.example/x')
    })

    it('C1: shows the admin snapshot inline when the public action has none', async () => {
      await mountEntry(baseAction, undefined, {
        contentSnapshot: { text: 'admin-only text', capturedCid },
      })
      expect(target.querySelector('details')).toBeNull()
      expect(target.textContent).toContain('admin-only text')
    })

    function previewToggle(): HTMLButtonElement | undefined {
      return [...target.querySelectorAll('button')].find((button) =>
        ['Show more', 'Show less'].includes(button.textContent?.trim() ?? ''),
      )
    }

    const longSnapshot = {
      ...baseAction,
      actor,
      subject: post,
      contentSnapshot: {
        title: 'Free Steam keys',
        text: '<b>x</b> line 1\nline 2\nline 3\nline 4',
        linkUrl: 'https://spam.example/x',
        capturedCid,
      },
    }

    it('C3: offers no toggle when the preview is not clipped', async () => {
      await mountEntry(longSnapshot, resolvedNames)
      await client.tick()
      expect(previewToggle()).toBeUndefined()
    })

    it('C3: renders collapsed before any measurement', async () => {
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(120)
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(40)
      await mountEntry(longSnapshot, resolvedNames)
      const body = [...target.querySelectorAll('span')].find(
        (span) =>
          span.textContent?.includes('line 4') && !span.querySelector('span'),
      )
      expect(body?.classList.contains('line-clamp-2')).toBe(true)
      const toggle = previewToggle()
      if (toggle) expect(toggle.getAttribute('aria-expanded')).toBe('false')
    })

    it('C3: a clipped preview expands and collapses with an accessible button outside the subject link', async () => {
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(120)
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(40)
      await mountEntry(longSnapshot, resolvedNames)
      await client.tick()
      client.flushSync()

      const toggle = previewToggle()
      expect(toggle).toBeInstanceOf(HTMLButtonElement)
      if (!toggle) return
      expect(toggle.type).toBe('button')
      expect(toggle.closest('a')).toBeNull()
      expect(toggle.textContent?.trim()).toBe('Show more')
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      const controlled = toggle.getAttribute('aria-controls')
      expect(controlled).toBeTruthy()
      const preview = controlled ? document.getElementById(controlled) : null
      expect(preview?.textContent).toContain('line 4')
      expect(preview?.querySelectorAll('.line-clamp-2').length).toBe(3)

      toggle.click()
      client.flushSync()
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      expect(toggle.textContent?.trim()).toBe('Show less')
      expect(preview?.querySelectorAll('.line-clamp-2').length).toBe(0)
      expect(target.textContent).toContain('<b>x</b> line 1')
      expect(target.querySelector('b, strong')).toBeNull()
      expect(hrefs()).not.toContain('https://spam.example/x')
      expect(navigation.goto).not.toHaveBeenCalled()

      toggle.click()
      client.flushSync()
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      expect(toggle.textContent?.trim()).toBe('Show more')
      expect(preview?.querySelectorAll('.line-clamp-2').length).toBe(3)
    })
  })

  describe('account subjects and roster entries', () => {
    const moderator = { did: 'did:plc:mod' as DID }
    const accountUri = 'at://did:plc:spam' as AtUri
    const communityAction: ModerationActionView = {
      ...baseAction,
      authorityDid: 'did:plc:c' as DID,
      scope: { kind: 'community', communityDid: 'did:plc:c' as DID },
      actor: moderator,
      subject: { uri: accountUri },
    }
    const accountNames: ModlogNames = {
      actorHandles: {
        'did:plc:mod': 'mod.test',
        'did:plc:spam': 'spam.test',
        'did:plc:admin': 'admin.test',
      },
      communityNames: { 'did:plc:c': 'Gardening' },
    }

    /** The actor-verb sentence with whitespace runs collapsed. */
    function actorLine(): string {
      return (target.querySelector('p')?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim()
    }

    /** The href of the link whose visible text is `text`. */
    function linkHref(text: string): string | null | undefined {
      return [...target.querySelectorAll('a')]
        .find((link) => link.textContent?.trim() === text)
        ?.getAttribute('href')
    }

    it.each([
      {
        caseName: 'resolved account and community',
        action: communityAction,
        admin: undefined,
        names: accountNames,
        line: '@mod.test banned @spam.test from Gardening',
        accountText: '@spam.test',
        accountHref: '/profile/spam.test',
      },
      {
        caseName: 'account missing from the names',
        action: communityAction,
        admin: undefined,
        names: {
          actorHandles: { 'did:plc:mod': 'mod.test' },
          communityNames: { 'did:plc:c': 'Gardening' },
        },
        line: '@mod.test banned did:plc:spam from Gardening',
        accountText: 'did:plc:spam',
        accountHref: '/profile/did:plc:spam',
      },
      {
        caseName:
          'admin view with the account only on the private subject and the community only as the authority',
        action: {
          ...baseAction,
          authorityDid: 'did:plc:c' as DID,
          scope: { kind: 'community' },
        },
        admin: {
          actorDid: 'did:plc:mod' as DID,
          privateSubject: { uri: accountUri },
        },
        names: accountNames,
        line: '@mod.test banned @spam.test from Gardening',
        accountText: '@spam.test',
        accountHref: '/profile/spam.test',
      },
    ])(
      'B1: a community-scope removal of an account reads as a ban ($caseName)',
      async ({ action, admin, names, line, accountText, accountHref }) => {
        await mountEntry(action, names, admin)

        expect(actorLine()).toBe(line)
        expect(linkHref(accountText)).toBe(accountHref)
        expect(linkHref('Gardening')).toBe('/c/did:plc:c')
      },
    )

    it('B2: the matching restore of an account reads as an unban', async () => {
      await mountEntry({ ...communityAction, action: 'restore' }, accountNames)

      expect(actorLine()).toBe('@mod.test unbanned @spam.test from Gardening')
      expect(linkHref('@spam.test')).toBe('/profile/spam.test')
    })

    it.each([
      {
        action: 'grant-role',
        role: 'moderator',
        line: '@mod.test made @spam.test a moderator of Gardening',
      },
      {
        action: 'grant-role',
        role: 'owner',
        line: '@mod.test made @spam.test the owner of Gardening',
      },
      {
        action: 'remove-role',
        role: 'moderator',
        line: '@mod.test removed @spam.test as a moderator of Gardening',
      },
      {
        action: 'remove-role',
        role: 'owner',
        line: '@mod.test removed @spam.test as the owner of Gardening',
      },
      {
        action: 'transfer-ownership',
        role: 'owner',
        line: '@mod.test transferred ownership of Gardening to @spam.test',
      },
    ])(
      'B3: $action with role $role names the role and the account',
      async ({ action, role, line }) => {
        await mountEntry({ ...communityAction, action, role }, accountNames)

        expect(actorLine()).toBe(line)
        expect(linkHref('@spam.test')).toBe('/profile/spam.test')
      },
    )

    it('B3: a community-scope role change with no actor is credited to the community, never Server admin', async () => {
      await mountEntry(
        {
          ...communityAction,
          actor: undefined,
          action: 'grant-role',
          role: 'moderator',
        },
        accountNames,
      )

      expect(actorLine()).toBe(
        'Gardening made @spam.test a moderator of Gardening',
      )
      expect(entryText()).not.toContain('Server admin')
      const communityLinks = [...target.querySelectorAll('a')].filter(
        (link) => link.textContent?.trim() === 'Gardening',
      )
      expect(communityLinks.map((link) => link.getAttribute('href'))).toEqual([
        '/c/did:plc:c',
        '/c/did:plc:c',
      ])
    })

    it('a community-scope entry with no actor and an unresolved community name reads Server admin, never the raw DID', async () => {
      await mountEntry(
        { ...communityAction, actor: undefined, subject: undefined },
        { ...accountNames, communityNames: {} },
      )

      expect(entryText()).toContain('Server admin')
      expect(entryText()).not.toContain('did:plc:c')
      expect(linkHref('did:plc:c')).toBeUndefined()
    })

    it.each([
      {
        action: 'grant-role',
        role: undefined,
        line: '@mod.test gave @spam.test a role in Gardening',
      },
      {
        action: 'grant-role',
        role: 'curator',
        line: '@mod.test gave @spam.test a role in Gardening',
      },
      {
        action: 'remove-role',
        role: undefined,
        line: "@mod.test removed @spam.test's role in Gardening",
      },
      {
        action: 'remove-role',
        role: 'curator',
        line: "@mod.test removed @spam.test's role in Gardening",
      },
      {
        action: 'transfer-ownership',
        role: undefined,
        line: '@mod.test transferred Gardening to @spam.test',
      },
      {
        action: 'transfer-ownership',
        role: 'curator',
        line: '@mod.test transferred Gardening to @spam.test',
      },
    ])(
      'B4: $action with role $role uses the generic role sentence',
      async ({ action, role, line }) => {
        const entry: ModerationActionView =
          role === undefined
            ? { ...communityAction, action }
            : { ...communityAction, action, role }

        await expect(mountEntry(entry, accountNames)).resolves.toBeUndefined()
        expect(actorLine()).toBe(line)
      },
    )

    it('B5: says a Coves admin acted only when adminActing is true', async () => {
      await mountEntry(
        { ...communityAction, action: 'grant-role', adminActing: true },
        accountNames,
      )
      expect(entryText()).toContain('A Coves admin acted for this community')

      await mountEntry(
        { ...communityAction, action: 'grant-role' },
        accountNames,
      )
      expect(entryText()).not.toContain('A Coves admin acted')
    })

    it.each([
      {
        caseName: 'account subject',
        action: 'remove',
        subject: { uri: accountUri },
        line: '@admin.test removed @spam.test',
        accountText: '@spam.test',
        accountHref: '/profile/spam.test',
      },
      {
        caseName: 'account subject carrying a communityDid',
        action: 'remove',
        subject: { uri: accountUri, communityDid: 'did:plc:c' as DID },
        line: '@admin.test removed @spam.test',
        accountText: '@spam.test',
        accountHref: '/profile/spam.test',
      },
      {
        caseName: 'community DID as the subject',
        action: 'remove',
        subject: { uri: 'at://did:plc:c' as AtUri },
        line: '@admin.test removed did:plc:c',
        accountText: 'did:plc:c',
        accountHref: '/profile/did:plc:c',
      },
      {
        caseName: 'account subject restored',
        action: 'restore',
        subject: { uri: accountUri },
        line: '@admin.test restored @spam.test',
        accountText: '@spam.test',
        accountHref: '/profile/spam.test',
      },
    ])(
      'B6: an instance-scope $action of an at://<did> subject uses neutral wording with no ban, community or kind label ($caseName)',
      async ({ action, subject, line, accountText, accountHref }) => {
        await mountEntry(
          {
            ...baseAction,
            action,
            actor: { did: 'did:plc:admin' as DID },
            subject,
          },
          accountNames,
        )

        expect(actorLine()).toBe(line)
        expect(linkHref(accountText)).toBe(accountHref)
        const text = entryText()
        for (const absent of [
          'banned',
          ' from ',
          'Gardening',
          'Post',
          'Comment',
          'Content',
        ]) {
          expect(text).not.toContain(absent)
        }
      },
    )
  })
})
