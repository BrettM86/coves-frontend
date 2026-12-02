import { SvelteSet } from 'svelte/reactivity'

/**
 * Per-account ordering between the first-sign-in flow and the Bluesky import
 * offer. An account is settled once its first-sign-in check has answered
 * without showing the flow, or the flow has fully finished; the import offer
 * waits until then.
 */
const settled = new SvelteSet<string>()
/** Accounts already checked in this page lifetime; a reload asks again. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read only inside claimFirstSignInCheck, never reactively
const checked = new Set<string>()

/** True the first time `did` is claimed in this page lifetime, false after. */
export function claimFirstSignInCheck(did: string): boolean {
  if (checked.has(did)) return false
  checked.add(did)
  return true
}

export function releaseAfterFirstSignIn(did: string): void {
  settled.add(did)
}

/** Whether the first-sign-in check for `did` has settled (reactive). */
export function firstSignInSettled(did: string): boolean {
  return settled.has(did)
}
