import type { UpdateProfileInput } from '$lib/api/coves/types'
import {
  encodeAvatarInput,
  encodeBannerInput,
} from '$lib/feature/profile-edit/profile-form'

/**
 * The updateProfile input for the first-sign-in profile card, or null when
 * nothing was entered. Only the entered fields are sent: an empty name or
 * bio is omitted so it never clears an existing one, and the avatar and
 * banner are sent only when chosen.
 */
export async function firstSignInProfileInput(values: {
  displayName: string
  bio?: string
  avatarFile?: File
  bannerFile?: File
}): Promise<UpdateProfileInput | null> {
  const displayName = values.displayName.trim()
  const description = values.bio?.trim() ?? ''
  const text = {
    ...(displayName ? { displayName } : {}),
    ...(description ? { description } : {}),
  }
  const avatar = values.avatarFile
    ? await encodeAvatarInput(values.avatarFile)
    : {}
  const banner = values.bannerFile
    ? await encodeBannerInput(values.bannerFile)
    : {}
  const input: UpdateProfileInput = { ...text, ...avatar, ...banner }
  return Object.keys(input).length > 0 ? input : null
}
