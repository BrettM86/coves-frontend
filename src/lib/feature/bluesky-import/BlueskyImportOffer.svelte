<script lang="ts">
  import { page } from '$app/state'
  import { coves } from '$lib/api/client.svelte'
  import type {
    BlueskyProfileImportField,
    ImportBlueskyProfileOutput,
  } from '$lib/api/coves/types'
  import { profile } from '$lib/app/state/auth.svelte'
  import {
    endImportOffer,
    importOfferStarted,
    recordImportedProfile,
    startImportOffer,
  } from '$lib/feature/first-sign-in/gate.svelte'
  import { shouldRunFirstSignInOnPath } from '$lib/feature/first-sign-in/route'
  import BlueskyImportDialog from './BlueskyImportDialog.svelte'
  import { warnImportFailure } from './failure-log'
  import { shouldOfferOnPath } from './offer-route'
  import { claimAutomaticCheck } from './session-claim'

  let open = $state(false)
  let fields = $state<BlueskyProfileImportField[]>()
  /** The account the open offer belongs to. */
  let offeredDid = $state<string>()
  /**
   * How many modal markers page.state held when the offer opened. Once the
   * offer closes, its marker leaves page.state (Back is asynchronous), and
   * only then may the first-sign-in flow open its own dialog.
   */
  let modalDepth = 0

  /** Whether `did` is still the signed-in viewer on a page that may offer. */
  function stillApplies(did: string): boolean {
    const viewer = profile.current
    return (
      viewer.type === 'authenticated' &&
      viewer.did === did &&
      shouldOfferOnPath(page.url.pathname)
    )
  }

  /** The Bluesky text the import copied, for the first-sign-in welcome card. */
  function recordImport(did: string, result: ImportBlueskyProfileOutput): void {
    const text = (name: 'displayName' | 'description') =>
      result.imported.includes(name)
        ? fields?.find((row) => row.field === name)?.bluesky
        : undefined
    recordImportedProfile(did, {
      displayName: text('displayName'),
      bio: text('description'),
    })
  }

  $effect(() => {
    const viewer = profile.current
    if (viewer.type !== 'authenticated') return
    const pathname = page.url.pathname
    if (!shouldOfferOnPath(pathname) || !shouldRunFirstSignInOnPath(pathname))
      return
    const did = viewer.did
    if (importOfferStarted(did)) return
    // Claimed earlier this tab session: no offer, and nothing to wait for.
    if (!claimAutomaticCheck(did)) {
      endImportOffer(did)
      return
    }
    startImportOffer(did)
    coves()
      .getBlueskyProfileImport()
      .then(
        (result) => {
          if (result.status !== 'offer' || !stillApplies(did)) {
            endImportOffer(did)
            return
          }
          fields = result.fields
          offeredDid = did
          modalDepth = page.state.openModals?.length ?? 0
          open = true
        },
        (error: unknown) => {
          // The offer is optional; a failed check is not retried this
          // session and is not shown to the user.
          warnImportFailure('Bluesky import offer check failed', error)
          endImportOffer(did)
        },
      )
  })

  // An offer belongs to one account: signing out or switching accounts closes
  // it without recording a dismissal for either account.
  $effect(() => {
    if (!open) return
    const viewer = profile.current
    if (viewer.type !== 'authenticated' || viewer.did !== offeredDid)
      open = false
  })

  // A closed offer, imported or not, ends once its modal marker has left
  // page.state, so the first-sign-in dialog never opens on top of it.
  $effect(() => {
    if (open || !offeredDid) return
    if ((page.state.openModals?.length ?? 0) > modalDepth) return
    endImportOffer(offeredDid)
    offeredDid = undefined
  })
</script>

{#if fields}
  {#key fields}
    <BlueskyImportDialog
      bind:open
      mode="offer"
      {fields}
      onimportsucceeded={(result) => {
        if (offeredDid) recordImport(offeredDid, result)
      }}
    />
  {/key}
{/if}
