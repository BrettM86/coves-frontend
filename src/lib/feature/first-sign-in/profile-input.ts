import type { UpdateProfileInput } from '$lib/api/coves/types'

export function firstSignInProfileInput(_values: {
  displayName: string
  avatarFile?: File
}): Promise<UpdateProfileInput | null> {
  return Promise.resolve(null)
}
