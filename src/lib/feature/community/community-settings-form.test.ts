import { describe, expect, it } from 'vitest'
import type { CommunityViewDetailed } from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'
import {
  CommunitySettingsFormError,
  communityImageProblem,
  communitySettingsChanged,
  communityUpdateInput,
  countGraphemes,
  initialCommunitySettings,
  type CommunityImageKind,
  type CommunitySettingsValues,
} from './community-settings-form'

const communityDid = 'did:plc:modarea' as DID

const initial: CommunitySettingsValues = {
  displayName: 'Mod Area',
  description: 'Where moderators meet.',
  contentWarnings: ['nsfw', 'violence'],
  unofferedContentWarnings: ['spoilers'],
}

function fileOfSize(bytes: number, type: string, name = 'a.png'): File {
  return new File([new Uint8Array(bytes)], name, { type })
}

function fileOfBytes(bytes: number[], type: string): File {
  return new File([new Uint8Array(bytes)], 'a.png', { type })
}

describe('communityUpdateInput', () => {
  it.each<{
    label: string
    changes: Partial<CommunitySettingsValues>
    expected: object
  }>([
    {
      label: 'nothing changed',
      changes: {},
      expected: { communityDid: 'did:plc:modarea' },
    },
    {
      label: 'display name changed',
      changes: { displayName: 'Moderators' },
      expected: {
        communityDid: 'did:plc:modarea',
        displayName: 'Moderators',
      },
    },
    {
      label: 'description changed',
      changes: { description: 'A new description.' },
      expected: {
        communityDid: 'did:plc:modarea',
        description: 'A new description.',
      },
    },
    {
      label: 'content warnings changed, keeping the unoffered ones',
      changes: { contentWarnings: ['violence'] },
      expected: {
        communityDid: 'did:plc:modarea',
        contentWarnings: ['violence', 'spoilers'],
      },
    },
    {
      label:
        'every offered content warning cleared, keeping the unoffered ones',
      changes: { contentWarnings: [] },
      expected: {
        communityDid: 'did:plc:modarea',
        contentWarnings: ['spoilers'],
      },
    },
    {
      label: 'content warnings all cleared with none unoffered',
      changes: { contentWarnings: [], unofferedContentWarnings: [] },
      expected: { communityDid: 'did:plc:modarea', contentWarnings: [] },
    },
    {
      label: 'content warnings the same set in another order',
      changes: { contentWarnings: ['violence', 'nsfw'] },
      expected: { communityDid: 'did:plc:modarea' },
    },
  ])(
    'B4: sends only changed fields when $label',
    async ({ changes, expected }) => {
      const input = await communityUpdateInput(communityDid, initial, {
        ...initial,
        ...changes,
      })

      expect(input).toStrictEqual(expected)
    },
  )

  it.each<{ kind: CommunityImageKind; type: string; expected: object }>([
    {
      kind: 'avatar',
      type: 'image/png',
      expected: {
        communityDid: 'did:plc:modarea',
        avatarBlob: 'AQID',
        avatarMimeType: 'image/png',
      },
    },
    {
      kind: 'banner',
      type: 'image/png',
      expected: {
        communityDid: 'did:plc:modarea',
        bannerBlob: 'AQID',
        bannerMimeType: 'image/png',
      },
    },
    {
      kind: 'avatar',
      type: 'image/jpeg',
      expected: {
        communityDid: 'did:plc:modarea',
        avatarBlob: 'AQID',
        avatarMimeType: 'image/jpeg',
      },
    },
    {
      kind: 'banner',
      type: 'image/webp',
      expected: {
        communityDid: 'did:plc:modarea',
        bannerBlob: 'AQID',
        bannerMimeType: 'image/webp',
      },
    },
  ])(
    'B5: a picked $kind of type $type is sent base64-encoded with its MIME type',
    async ({ kind, type, expected }) => {
      const file = fileOfBytes([1, 2, 3], type)
      const values: CommunitySettingsValues =
        kind === 'avatar'
          ? { ...initial, avatarFile: file }
          : { ...initial, bannerFile: file }

      const input = await communityUpdateInput(communityDid, initial, values)

      expect(input).toStrictEqual(expected)
    },
  )

  it.each<{
    label: string
    changes: Partial<CommunitySettingsValues>
    code: string
  }>([
    {
      label: 'a gif avatar',
      changes: { avatarFile: fileOfSize(3, 'image/gif', 'a.gif') },
      code: 'avatar-invalid-type',
    },
    {
      label: 'an over-size banner',
      changes: { bannerFile: fileOfSize(2_000_001, 'image/png') },
      code: 'banner-too-large',
    },
  ])('B6: $label throws a form error', async ({ changes, code }) => {
    const outcome = await communityUpdateInput(communityDid, initial, {
      ...initial,
      ...changes,
    }).then(
      () => 'resolved',
      (rejection: unknown) => rejection,
    )

    expect(outcome).toBeInstanceOf(CommunitySettingsFormError)
    expect(outcome).toMatchObject({ code })
  })
})

describe('initialCommunitySettings', () => {
  it('keeps record warnings the form does not offer, known or not, apart from the offered ones', () => {
    const community = {
      displayName: 'Mod Area',
      description: 'Where moderators meet.',
      visibility: 'unlisted',
      contentWarnings: ['nsfw', 'spoilers', 'gore'],
      allowExternalDiscovery: true,
    } as unknown as CommunityViewDetailed

    const settings = initialCommunitySettings(community)

    expect(settings.contentWarnings).toStrictEqual(['nsfw'])
    expect(settings.unofferedContentWarnings).toStrictEqual([
      'spoilers',
      'gore',
    ])
  })
})

describe('communitySettingsChanged', () => {
  it.each<{
    label: string
    changes: Partial<CommunitySettingsValues>
    expected: boolean
  }>([
    { label: 'identical values', changes: {}, expected: false },
    {
      label: 'display name changed',
      changes: { displayName: 'Moderators' },
      expected: true,
    },
    {
      label: 'description changed',
      changes: { description: 'A new description.' },
      expected: true,
    },
    {
      label: 'content warnings changed',
      changes: { contentWarnings: ['nsfw'] },
      expected: true,
    },
    {
      label: 'content warnings the same set in another order',
      changes: { contentWarnings: ['violence', 'nsfw'] },
      expected: false,
    },
    {
      label: 'only an avatar picked',
      changes: { avatarFile: fileOfSize(3, 'image/png') },
      expected: true,
    },
    {
      label: 'only a banner picked',
      changes: { bannerFile: fileOfSize(3, 'image/png') },
      expected: true,
    },
  ])('B4: $label → $expected', ({ changes, expected }) => {
    expect(communitySettingsChanged(initial, { ...initial, ...changes })).toBe(
      expected,
    )
  })
})

describe('communityImageProblem', () => {
  it.each<{
    label: string
    kind: CommunityImageKind
    file: File
    expected: string | undefined
  }>([
    {
      label: 'a gif avatar',
      kind: 'avatar',
      file: fileOfSize(3, 'image/gif', 'a.gif'),
      expected: 'invalid-type',
    },
    {
      label: 'a gif banner',
      kind: 'banner',
      file: fileOfSize(3, 'image/gif', 'a.gif'),
      expected: 'invalid-type',
    },
    {
      label: 'an avatar of exactly 1_000_000 bytes',
      kind: 'avatar',
      file: fileOfSize(1_000_000, 'image/png'),
      expected: undefined,
    },
    {
      label: 'an avatar of 1_000_001 bytes',
      kind: 'avatar',
      file: fileOfSize(1_000_001, 'image/png'),
      expected: 'too-large',
    },
    {
      label: 'a banner of exactly 2_000_000 bytes',
      kind: 'banner',
      file: fileOfSize(2_000_000, 'image/png'),
      expected: undefined,
    },
    {
      label: 'a banner of 2_000_001 bytes',
      kind: 'banner',
      file: fileOfSize(2_000_001, 'image/png'),
      expected: 'too-large',
    },
  ])('B6: $label → $expected', ({ kind, file, expected }) => {
    expect(communityImageProblem(kind, file)).toBe(expected)
  })
})

describe('countGraphemes', () => {
  it.each<{ label: string; text: string; expected: number }>([
    { label: 'a family emoji', text: '👨‍👩‍👧', expected: 1 },
    { label: 'e with a combining accent', text: 'é', expected: 1 },
    { label: 'plain ASCII', text: 'Mod Area', expected: 8 },
  ])('B7: $label counts as $expected', ({ text, expected }) => {
    expect(countGraphemes(text)).toBe(expected)
  })
})

describe('communityUpdateInput with an unknown record warning', () => {
  it('sends the unknown warning back when an offered warning changes', async () => {
    const community = {
      displayName: 'Mod Area',
      description: 'Where moderators meet.',
      contentWarnings: ['nsfw', 'gore'],
    } as unknown as CommunityViewDetailed
    const start = initialCommunitySettings(community)

    const input = await communityUpdateInput(communityDid, start, {
      ...start,
      contentWarnings: ['violence'],
    })

    expect(input.contentWarnings).toStrictEqual(['violence', 'gore'])
  })
})
