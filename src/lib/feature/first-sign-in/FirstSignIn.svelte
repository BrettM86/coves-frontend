<script lang="ts">
  import { page } from '$app/state'
  import { coves } from '$lib/api/client.svelte'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { log } from '$lib/app/util/log'
  import FirstSignInDialog from './FirstSignInDialog.svelte'
  import {
    claimFirstSignInCheck,
    holdForFirstSignIn,
    releaseAfterFirstSignIn,
  } from './gate.svelte'
  import { shouldRunFirstSignInOnPath } from './route'

  /** The account the server said to show the flow to, until it finishes. */
  let flowDid = $state<string>()
  let open = $state(false)
  /** Whether the dialog for flowDid has opened; it never reopens once closed. */
  let opened = false

  function isViewer(did: string): boolean {
    const viewer = profile.current
    return viewer.type === 'authenticated' && viewer.did === did
  }

  function end(did: string): void {
    releaseAfterFirstSignIn(did)
    if (flowDid === did) {
      flowDid = undefined
      open = false
      opened = false
    }
  }

  $effect(() => {
    const viewer = profile.current
    if (viewer.type !== 'authenticated') return
    if (!shouldRunFirstSignInOnPath(page.url.pathname)) return
    const did = viewer.did
    if (!claimFirstSignInCheck(did)) return
    holdForFirstSignIn(did)
    coves()
      .getFirstSignIn()
      .then(
        (result) => {
          if (result.show && isViewer(did)) flowDid = did
          else releaseAfterFirstSignIn(did)
        },
        (error: unknown) => {
          // AccountNotFound: no Coves record yet; the server asks again at
          // the next sign-in.
          if (!(
            error instanceof XrpcError && error.errorName === 'AccountNotFound'
          ))
            log.warn('[firstSignIn] check failed', error)
          releaseAfterFirstSignIn(did)
        },
      )
  })

  // The flow belongs to one account: signing out or switching accounts ends
  // it without recording a dismissal. A flow waiting off an allowed page opens
  // when the viewer is next on one.
  $effect(() => {
    if (!flowDid) return
    if (!isViewer(flowDid)) end(flowDid)
    else if (!opened && shouldRunFirstSignInOnPath(page.url.pathname)) {
      opened = true
      open = true
    }
  })
</script>

{#if flowDid}
  {#key flowDid}
    <FirstSignInDialog
      did={flowDid}
      bind:open
      onfinished={() => {
        if (flowDid) end(flowDid)
      }}
    />
  {/key}
{/if}
