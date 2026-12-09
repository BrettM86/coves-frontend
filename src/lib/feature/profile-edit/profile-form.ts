import type {
  ProfileImageMimeType,
  ProfileViewDetailed,
  UpdateProfileInput,
} from '$lib/api/coves/types'

export interface ProfileFormValues {
  displayName: string
  bio: string
  avatarFile?: File
}

export type ProfileFormErrorCode =
  | 'avatar-too-large'
  | 'avatar-invalid-type'
  | 'banner-too-large'
  | 'banner-invalid-type'

export class ProfileFormError extends Error {
  constructor(readonly code: ProfileFormErrorCode) {
    super(code)
    this.name = 'ProfileFormError'
  }
}

const maximumAvatarBytes = 1_000_000
const maximumBannerBytes = 2_000_000

function isAllowedAvatarMimeType(value: string): value is ProfileImageMimeType {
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

export function initialProfileValues(
  profile: ProfileViewDetailed,
): ProfileFormValues {
  return {
    displayName: profile.displayName ?? '',
    bio: profile.description ?? '',
    avatarFile: undefined,
  }
}

/** Validates and base64-encodes a profile image for updateProfile. */
async function encodeProfileImage(
  file: File,
  maximumBytes: number,
  tooLarge: ProfileFormErrorCode,
  invalidType: ProfileFormErrorCode,
): Promise<{ blob: string; mimeType: ProfileImageMimeType }> {
  if (file.size > maximumBytes) throw new ProfileFormError(tooLarge)
  if (!isAllowedAvatarMimeType(file.type))
    throw new ProfileFormError(invalidType)

  const bytes = new Uint8Array(await readFile(file))
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return { blob: btoa(binary), mimeType: file.type }
}

/** Validates and base64-encodes an avatar file for updateProfile. */
export async function encodeAvatarInput(
  avatarFile: File,
): Promise<{ avatarBlob: string; avatarMimeType: ProfileImageMimeType }> {
  const { blob, mimeType } = await encodeProfileImage(
    avatarFile,
    maximumAvatarBytes,
    'avatar-too-large',
    'avatar-invalid-type',
  )
  return { avatarBlob: blob, avatarMimeType: mimeType }
}

/** Validates and base64-encodes a banner file for updateProfile. */
export async function encodeBannerInput(
  bannerFile: File,
): Promise<{ bannerBlob: string; bannerMimeType: ProfileImageMimeType }> {
  const { blob, mimeType } = await encodeProfileImage(
    bannerFile,
    maximumBannerBytes,
    'banner-too-large',
    'banner-invalid-type',
  )
  return { bannerBlob: blob, bannerMimeType: mimeType }
}

export async function profileUpdateInput(
  values: ProfileFormValues,
): Promise<UpdateProfileInput> {
  const textFields = {
    displayName: values.displayName,
    description: values.bio,
  }

  if (values.avatarFile)
    return { ...textFields, ...(await encodeAvatarInput(values.avatarFile)) }

  return textFields
}

/** The i18n key for each ProfileFormError code. */
export const profileFormErrorKey: Record<ProfileFormErrorCode, string> = {
  'avatar-too-large': 'form.profile.avatarTooLarge',
  'avatar-invalid-type': 'form.profile.avatarInvalidType',
  'banner-too-large': 'form.profile.bannerTooLarge',
  'banner-invalid-type': 'form.profile.avatarInvalidType',
}
