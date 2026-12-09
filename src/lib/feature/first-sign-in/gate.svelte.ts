import { SvelteMap } from 'svelte/reactivity'

/**
 * Per-account ordering between the Bluesky import offer and the first-sign-in
 * flow. The import offer goes first; the first-sign-in flow opens once the
 * account's import offer has ended: its check answered without an offer, or
 * the offer dialog closed, imported or not.
 */
const importOffers = new SvelteMap<string, 'checking' | 'ended'>()
/** Accounts already checked in this page lifetime; a reload asks again. */
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- read only inside claimFirstSignInCheck, never reactively
const checked = new Set<string>()

/** Profile text the import offer copied from Bluesky, for the welcome card. */
export interface ImportedProfileText {
  displayName?: string
  bio?: string
}

const importedProfiles = new SvelteMap<string, ImportedProfileText>()

/** True the first time `did` is claimed in this page lifetime, false after. */
export function claimFirstSignInCheck(did: string): boolean {
  if (checked.has(did)) return false
  checked.add(did)
  return true
}

/** Whether the import offer for `did` has started or ended in this page (reactive). */
export function importOfferStarted(did: string): boolean {
  return importOffers.has(did)
}

export function startImportOffer(did: string): void {
  importOffers.set(did, 'checking')
}

export function endImportOffer(did: string): void {
  importOffers.set(did, 'ended')
}

/** Whether the import offer for `did` has ended (reactive). */
export function importOfferEnded(did: string): boolean {
  return importOffers.get(did) === 'ended'
}

export function recordImportedProfile(
  did: string,
  text: ImportedProfileText,
): void {
  importedProfiles.set(did, text)
}

/** What the import offer copied for `did`, if it imported (reactive). */
export function importedProfile(did: string): ImportedProfileText | undefined {
  return importedProfiles.get(did)
}
