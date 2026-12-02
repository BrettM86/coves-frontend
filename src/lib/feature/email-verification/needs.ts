import type { ProfileInfo } from '$lib/app/state/auth.svelte'

/**
 * Whether the viewer should be offered email verification. Viewers not hosted
 * on the Coves PDS have no verifiedMethods and are never offered it.
 */
export function needsEmailVerification(profile: ProfileInfo): boolean {
  return (
    profile.type === 'authenticated' &&
    Array.isArray(profile.verifiedMethods) &&
    !profile.verifiedMethods.includes('email')
  )
}
