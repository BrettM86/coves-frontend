import { profile } from '$lib/app/state/auth.svelte'

/** The one shared sign-in prompt, mounted by the root layout. */
export const signInPrompt = $state({ open: false })

/**
 * Gate for write actions. Returns true when the reader is signed in. A guest
 * gets the sign-in prompt instead. An expired session gets the session
 * recovery banner back, even if dismissed, since that banner asks the reader
 * to sign in again.
 */
export function requireSignIn(): boolean {
  if (profile.isAuthenticated) return true
  if (profile.sessionExpired) profile.reopenSessionExpiration()
  else signInPrompt.open = true
  return false
}
