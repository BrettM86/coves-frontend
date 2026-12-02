import type { UpdateProfileInput } from '$lib/api/coves/types'
import { encodeAvatarInput } from '$lib/feature/profile-edit/profile-form'

/**
 * The updateProfile input for the first-sign-in profile step, or null when
 * nothing was entered. An empty name is omitted so it never clears an existing
 * one, and the bio is never sent so it stays as it is.
 */
export async function firstSignInProfileInput(values: {
  displayName: string
  avatarFile?: File
}): Promise<UpdateProfileInput | null> {
  const displayName = values.displayName.trim()
  const textFields = displayName ? { displayName } : {}
  if (values.avatarFile)
    return { ...textFields, ...(await encodeAvatarInput(values.avatarFile)) }
  return displayName ? textFields : null
}
