import { SvelteSet } from 'svelte/reactivity'

/**
 * Per-account ordering between the first-sign-in flow and the Bluesky import
 * offer. The flow holds an account while its check is pending and until the
 * flow has fully finished; the import offer waits while it is held.
 */
const held = new SvelteSet<string>()
/** Accounts already checked in this page lifetime; a reload asks again. */
const checked = new SvelteSet<string>()

/** True the first time `did` is claimed in this page lifetime, false after. */
export function claimFirstSignInCheck(did: string): boolean {
  if (checked.has(did)) return false
  checked.add(did)
  return true
}

export function holdForFirstSignIn(did: string): void {
  held.add(did)
}

export function releaseAfterFirstSignIn(did: string): void {
  held.delete(did)
}

/** Whether the first-sign-in flow for `did` is still pending or open (reactive). */
export function isHeldForFirstSignIn(did: string): boolean {
  return held.has(did)
}

export function firstSignInSettled(_did: string): boolean {
  return false
}
