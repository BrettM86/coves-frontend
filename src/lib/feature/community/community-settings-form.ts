import type {
  CommunityContentWarning,
  CommunityImageMimeType,
  CommunityViewDetailed,
  CommunityVisibility,
  UpdateCommunityInput,
} from '$lib/api/coves/types'
import type { DID } from '$lib/types/atproto'

export interface CommunitySettingsValues {
  displayName: string
  description: string
  visibility: CommunityVisibility
  contentWarnings: CommunityContentWarning[]
  allowExternalDiscovery: boolean
  avatarFile?: File
  bannerFile?: File
}

export type CommunityImageKind = 'avatar' | 'banner'

export type CommunityImageProblem = 'invalid-type' | 'too-large'

export type CommunitySettingsFormErrorCode =
  `${CommunityImageKind}-${CommunityImageProblem}`

export class CommunitySettingsFormError extends Error {
  constructor(readonly code: CommunitySettingsFormErrorCode) {
    super(code)
    this.name = 'CommunitySettingsFormError'
  }
}

export const COMMUNITY_DISPLAY_NAME_LIMIT = 128
export const COMMUNITY_DESCRIPTION_LIMIT = 1000

const maximumImageBytes: Record<CommunityImageKind, number> = {
  avatar: 1_000_000,
  banner: 2_000_000,
}

const contentWarningValues: readonly CommunityContentWarning[] = [
  'nsfw',
  'violence',
  'spoilers',
]

function isContentWarning(value: string): value is CommunityContentWarning {
  return contentWarningValues.some((warning) => warning === value)
}

function isAllowedImageMimeType(
  value: string,
): value is CommunityImageMimeType {
  return (
    value === 'image/png' || value === 'image/jpeg' || value === 'image/webp'
  )
}

function readFile(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer()

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('File read failed'))
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result)
      else reject(new Error('File reader returned an unexpected result'))
    }
    reader.readAsArrayBuffer(file)
  })
}

async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await readFile(file))
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

export function initialCommunitySettings(
  community: CommunityViewDetailed,
): CommunitySettingsValues {
  return {
    displayName: community.displayName ?? '',
    description: community.description ?? '',
    visibility: community.visibility ?? 'public',
    contentWarnings: (community.contentWarnings ?? []).filter(isContentWarning),
    allowExternalDiscovery: community.allowExternalDiscovery,
  }
}

export function communityImageProblem(
  kind: CommunityImageKind,
  file: File,
): CommunityImageProblem | undefined {
  if (!isAllowedImageMimeType(file.type)) return 'invalid-type'
  if (file.size > maximumImageBytes[kind]) return 'too-large'
  return undefined
}

const graphemeSegmenter = new Intl.Segmenter(undefined, {
  granularity: 'grapheme',
})

export function countGraphemes(text: string): number {
  return [...graphemeSegmenter.segment(text)].length
}

function sameWarnings(
  first: CommunityContentWarning[],
  second: CommunityContentWarning[],
): boolean {
  const firstSet = new Set(first)
  const secondSet = new Set(second)
  return (
    firstSet.size === secondSet.size &&
    [...firstSet].every((warning) => secondSet.has(warning))
  )
}

export function communitySettingsChanged(
  initial: CommunitySettingsValues,
  values: CommunitySettingsValues,
): boolean {
  return (
    initial.displayName !== values.displayName ||
    initial.description !== values.description ||
    initial.visibility !== values.visibility ||
    initial.allowExternalDiscovery !== values.allowExternalDiscovery ||
    !sameWarnings(initial.contentWarnings, values.contentWarnings) ||
    values.avatarFile !== undefined ||
    values.bannerFile !== undefined
  )
}

async function encodedImage(
  kind: CommunityImageKind,
  file: File,
): Promise<{ blob: string; mimeType: CommunityImageMimeType }> {
  const mimeType = file.type
  if (!isAllowedImageMimeType(mimeType))
    throw new CommunitySettingsFormError(`${kind}-invalid-type`)
  if (file.size > maximumImageBytes[kind])
    throw new CommunitySettingsFormError(`${kind}-too-large`)
  return { blob: await base64Of(file), mimeType }
}

export async function communityUpdateInput(
  communityDid: DID,
  initial: CommunitySettingsValues,
  values: CommunitySettingsValues,
): Promise<UpdateCommunityInput> {
  const input: UpdateCommunityInput = { communityDid }
  if (values.displayName !== initial.displayName)
    input.displayName = values.displayName
  if (values.description !== initial.description)
    input.description = values.description
  if (values.visibility !== initial.visibility)
    input.visibility = values.visibility
  if (!sameWarnings(initial.contentWarnings, values.contentWarnings))
    input.contentWarnings = [...values.contentWarnings]
  if (values.allowExternalDiscovery !== initial.allowExternalDiscovery)
    input.allowExternalDiscovery = values.allowExternalDiscovery
  if (values.avatarFile) {
    const avatar = await encodedImage('avatar', values.avatarFile)
    input.avatarBlob = avatar.blob
    input.avatarMimeType = avatar.mimeType
  }
  if (values.bannerFile) {
    const banner = await encodedImage('banner', values.bannerFile)
    input.bannerBlob = banner.blob
    input.bannerMimeType = banner.mimeType
  }
  return input
}
