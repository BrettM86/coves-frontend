import type { ProfileInfo } from '$lib/app/state/auth.svelte'

/** Whether the viewer should be offered email verification. */
export function needsEmailVerification(_profile: ProfileInfo): boolean {
  return false
}
