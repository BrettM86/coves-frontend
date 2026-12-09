<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { goto } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type { CreationAllowance } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { locale, t } from '$lib/app/state/i18n'
  import { LOCAL_INSTANCE_DOMAIN } from '$lib/app/state/instance/domain'
  import { communityLink } from '$lib/app/util/links'
  import { log } from '$lib/app/util/log'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import {
    COMMUNITY_DESCRIPTION_MAX_LENGTH,
    COMMUNITY_DISPLAY_NAME_MAX_LENGTH,
    COMMUNITY_NAME_MAX_LENGTH,
    communityNamePreview,
    createCommunityErrorMessage,
    creationAllowanceNotice,
    firstInvalidCommunityNameChar,
    isCommunityNotFoundError,
    validateCommunityName,
    type CommunityNameError,
  } from './create-community'
  import MarkdownEditor from '$lib/feature/markdown/MarkdownEditor.svelte'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { Header } from '$lib/ui/layout'
  import { Button, Label, TextInput, toast } from '$lib/ui/kit'
  import { Check, Clock, Icon, Lock, X } from '$lib/ui/kit/icon'
  interface Props {
    formtitle?: import('svelte').Snippet
  }

  let { formtitle }: Props = $props()

  let formData = $state({
    name: '',
    displayName: '',
    description: '',
    submitting: false,
  })

  const nameErrorKeys: Record<CommunityNameError, string> = {
    required: 'form.createCommunity.nameRequired',
    tooShort: 'form.createCommunity.nameTooShort',
    tooLong: 'form.createCommunity.nameTooLong',
    invalidCharacters: 'form.createCommunity.nameInvalidCharacters',
    reservedPrefix: 'form.createCommunity.nameReservedPrefix',
  }
  const formId = $props.id()
  const nameInputId = `${formId}-name`
  const nameErrorId = `${formId}-name-error`
  const nameHelpId = `${formId}-name-help`
  const displayNameErrorId = `${formId}-display-name-error`
  const descriptionErrorId = `${formId}-description-error`

  let nameError = $derived(validateCommunityName(formData.name))
  // An empty name is only an error once the viewer has typed or submitted.
  let nameTouched = $state(false)
  let shownNameError = $derived(nameTouched ? nameError : undefined)
  let invalidNameChar = $derived(
    shownNameError === 'invalidCharacters'
      ? firstInvalidCommunityNameChar(formData.name)
      : undefined,
  )
  let namePreview = $derived(
    communityNamePreview(formData.name, LOCAL_INSTANCE_DOMAIN),
  )
  let nameElement: HTMLInputElement | undefined = $state()
  // The backend's verdict on the name last submitted, cleared once it changes.
  let takenName: string | undefined = $state()
  // Live availability verdict for the name currently typed.
  let checkedName: { name: string; status: 'available' | 'taken' } | undefined =
    $state()
  let availabilityRequest = 0

  let nameTaken = $derived(
    (takenName !== undefined && takenName === formData.name) ||
      (checkedName?.name === formData.name && checkedName.status === 'taken'),
  )
  let nameAvailable = $derived(
    !nameTaken &&
      !nameError &&
      checkedName?.name === formData.name &&
      checkedName.status === 'available',
  )
  let nameDescribedBy = $derived(
    [
      shownNameError || nameTaken ? nameErrorId : undefined,
      namePreview ? nameHelpId : undefined,
    ]
      .filter(Boolean)
      .join(' ') || undefined,
  )
  let descriptionTooLong = $derived(
    formData.description.length > COMMUNITY_DESCRIPTION_MAX_LENGTH,
  )
  // Blank required fields are only errors once the viewer has submitted.
  let submitAttempted = $state(false)
  let displayNameMissing = $derived(
    submitAttempted && formData.displayName.trim() == '',
  )
  let descriptionError = $derived(
    descriptionTooLong
      ? 'form.createCommunity.descriptionTooLong'
      : submitAttempted && formData.description.trim() == ''
        ? 'form.createCommunity.descriptionRequired'
        : undefined,
  )
  // The backend refused creation outright, so the form cannot succeed.
  let restricted = $state(false)

  // The signed-in viewer's creation allowance. Loading it never blocks the
  // form: on any failure the form behaves as if there were no limit.
  let allowance: CreationAllowance | undefined = $state()
  // The backend refused the last submit at the per-account limit.
  let refusedAtLimit = $state(false)
  let allowanceNotice = $derived(
    creationAllowanceNotice(allowance, refusedAtLimit),
  )
  let limitReached = $derived(allowanceNotice?.kind == 'reached')
  let nextAvailable = $derived(
    allowanceNotice?.kind == 'reached' && allowanceNotice.nextAvailableAt
      ? new Intl.DateTimeFormat($locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        }).format(allowanceNotice.nextAvailableAt)
      : undefined,
  )
  // Only the latest request may store its answer.
  let allowanceRequest = 0

  function loadAllowance() {
    const request = ++allowanceRequest
    try {
      coves()
        .getCreationAllowance()
        .then(
          (result) => {
            if (request == allowanceRequest) allowance = result
          },
          (err) => {
            // No allowance shown; the form works as without a limit.
            log.warn('[create community] getCreationAllowance failed', err)
          },
        )
    } catch (err) {
      log.warn('[create community] getCreationAllowance failed', err)
    }
  }

  // The allowance belongs to one account: switching or signing out drops it.
  let viewerDid = $derived(
    profile.current?.type === 'authenticated' ? profile.current.did : undefined,
  )
  $effect(() => {
    const did = viewerDid
    untrack(() => {
      allowanceRequest++
      allowance = undefined
      refusedAtLimit = false
      if (did) loadAllowance()
    })
  })

  $effect(() => {
    const name = formData.name
    const invalid = nameError !== undefined
    const request = ++availabilityRequest
    if (invalid) return

    const timer = setTimeout(() => {
      try {
        coves()
          .getCommunity({ community: name })
          .then(
            () => {
              if (request === availabilityRequest) {
                checkedName = { name, status: 'taken' }
              }
            },
            (err) => {
              if (request !== availabilityRequest) return
              if (isCommunityNotFoundError(err)) {
                checkHandle(name, request)
              } else if (checkedName?.name === name) {
                checkedName = undefined
              }
            },
          )
      } catch {
        // Availability check is advisory; submit still enforces uniqueness.
      }
    }, 300)

    return () => {
      clearTimeout(timer)
      availabilityRequest++
    }
  })

  // A person holding <name>.<domain> blocks the community handle too, so the
  // name is free only when the PDS has no account on it. Without the domain,
  // or on an invalid answer or a failed lookup, the check gives no verdict.
  function checkHandle(name: string, request: number) {
    const clear = () => {
      if (request === availabilityRequest && checkedName?.name === name) {
        checkedName = undefined
      }
    }
    if (!LOCAL_INSTANCE_DOMAIN) {
      clear()
      return
    }
    coves()
      .checkHandleAvailability({ handle: `${name}.${LOCAL_INSTANCE_DOMAIN}` })
      .then((result) => {
        if (request !== availabilityRequest) return
        if (result.available) {
          checkedName = { name, status: 'available' }
        } else if (result.reason === 'taken') {
          checkedName = { name, status: 'taken' }
        } else {
          clear()
        }
      }, clear)
  }

  async function submit() {
    if (formData.submitting || limitReached) return
    nameTouched = true
    submitAttempted = true
    if (!profile.current?.jwt) {
      toast({ content: $t('error.authentication_required'), type: 'error' })
      return
    }
    // Captured before the request: the fields stay editable while it runs.
    const submitted = {
      name: formData.name,
      displayName: formData.displayName.trim(),
      description: formData.description.trim(),
      visibility: 'public' as const,
    }
    if (nameTaken) {
      nameElement?.focus()
      return
    }
    if (
      nameError ||
      submitted.displayName == '' ||
      submitted.description == '' ||
      descriptionTooLong
    )
      return

    formData.submitting = true
    // Drop any pending availability lookup so it can't flag the name we just created.
    availabilityRequest++
    const submittedBy = viewerDid

    let res
    try {
      res = await coves().createCommunity(submitted)
    } catch (err) {
      formData.submitting = false
      if (err instanceof XrpcError && err.errorName === 'NameTaken') {
        takenName = submitted.name
        await tick()
        nameElement?.focus()
        return
      }
      if (
        err instanceof XrpcError &&
        err.errorName === 'CommunityCreationRestricted'
      ) {
        restricted = true
        return
      }
      if (err instanceof XrpcError && err.errorName === 'TooManyCommunities') {
        // A refusal for an account the viewer has since left says nothing
        // about the current one.
        if (submittedBy !== viewerDid) return
        // Drop the stale allowance and refetch it for the next free date.
        allowance = undefined
        refusedAtLimit = true
        loadAllowance()
        return
      }
      // The session recovery prompt handles an expired session.
      if (isExpiredSessionError(err) && profile.sessionExpired) return
      toast({
        content: createCommunityErrorMessage(err),
        type: 'error',
      })
      return
    }

    toast({
      content: $t('toast.createdCommunity'),
      type: 'success',
    })

    // The create response carries no `origin`, so this lands on the legacy
    // handle URL; the community page redirects to the canonical one. The form
    // stays busy until navigation finishes so a second submit cannot resend.
    await goto(communityLink({ ...res, name: submitted.name }))
  }
</script>

{#if restricted}
  <Placeholder
    icon={Lock}
    title={$t('form.createCommunity.restricted')}
    class="my-auto"
  />
{:else}
  <form
    onsubmit={(e) => {
      e.preventDefault()
      submit()
    }}
    class="flex flex-col gap-4 w-full"
  >
    {#if formtitle}{@render formtitle()}{:else}
      <Header>{$t('form.post.community')}</Header>
    {/if}
    {#if allowanceNotice?.kind == 'remaining'}
      <p class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('form.createCommunity.allowanceRemaining', {
          remaining: allowanceNotice.remaining,
        })}
      </p>
    {:else if allowanceNotice?.kind == 'reached'}
      <div
        role="status"
        class={[
          'flex gap-3 rounded-xl px-4 py-3 text-sm',
          'bg-slate-50 text-slate-700 dark:bg-zinc-900 dark:text-zinc-300',
          'border border-slate-200 dark:border-zinc-800',
        ]}
      >
        <Icon
          src={Clock}
          size="18"
          class="mt-0.5 shrink-0 text-slate-500 dark:text-zinc-400"
        />
        <p>
          {allowanceNotice.limit === undefined
            ? $t('form.createCommunity.tooManyCommunities')
            : $t('form.createCommunity.limitReached', {
                limit: allowanceNotice.limit,
              })}
          {#if nextAvailable}
            {$t('form.createCommunity.nextAvailable', { date: nextAvailable })}
          {/if}
        </p>
      </div>
    {/if}
    <div class="flex flex-col gap-1">
      <Label for={nameInputId} text={$t('form.name')} />
      <div
        class={[
          'shadow-xs border border-slate-200 border-b-slate-300 dark:border-zinc-800',
          'focus-within:border-primary-900 dark:focus-within:border-primary-100 focus-within:ring-2',
          'ring-slate-300 dark:ring-zinc-700 transition-colors',
          'bg-white dark:bg-zinc-900 rounded-xl flex flex-row items-center text-sm',
        ]}
      >
        <div class="relative min-w-0 flex-1 overflow-hidden">
          {#if LOCAL_INSTANCE_DOMAIN}
            <div
              aria-hidden="true"
              class="pointer-events-none absolute inset-0 flex items-center overflow-hidden px-3.5 py-1.5 text-sm"
            >
              <span class="invisible whitespace-nowrap">
                {formData.name || $t('form.createCommunity.namePlaceholder')}
              </span>
              <span
                class="select-none whitespace-nowrap text-slate-500 dark:text-zinc-400"
              >
                @{LOCAL_INSTANCE_DOMAIN}
              </span>
            </div>
          {/if}
          <input
            id={nameInputId}
            type="text"
            placeholder={$t('form.createCommunity.namePlaceholder')}
            bind:value={formData.name}
            bind:this={nameElement}
            maxlength={COMMUNITY_NAME_MAX_LENGTH}
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            aria-required="true"
            aria-invalid={shownNameError || nameTaken ? 'true' : undefined}
            aria-describedby={nameDescribedBy}
            oninput={() => {
              nameTouched = true
              formData.name = formData.name
                .toLowerCase()
                .replaceAll(/[\s_]+/g, '-')
            }}
            class="relative z-10 w-full bg-transparent px-3.5 py-1.5 text-sm focus:outline-hidden placeholder:text-slate-500 dark:placeholder:text-zinc-400"
          />
        </div>
        <div
          class="flex h-5 w-4 shrink-0 items-center justify-center py-1.5 pr-3 box-content"
          data-name-status={nameTaken
            ? 'taken'
            : nameAvailable
              ? 'available'
              : undefined}
        >
          {#if nameTaken}
            <Icon src={X} size="16" class="text-red-500" aria-hidden="true" />
          {:else if nameAvailable}
            <Icon
              src={Check}
              size="16"
              class="text-green-600 dark:text-green-500"
              aria-hidden="true"
            />
          {/if}
        </div>
      </div>
      <span class="sr-only" aria-live="polite">
        {nameTaken
          ? $t('form.createCommunity.nameTaken')
          : nameAvailable
            ? $t('form.createCommunity.nameAvailable')
            : ''}
      </span>
      {#if shownNameError}
        <p id={nameErrorId} class="text-sm text-red-500">
          {invalidNameChar
            ? $t('form.createCommunity.nameInvalidSymbol', {
                char: invalidNameChar,
              })
            : $t(nameErrorKeys[shownNameError])}
        </p>
      {:else if nameTaken}
        <p id={nameErrorId} class="text-sm text-red-500">
          {$t('form.createCommunity.nameTaken')}
        </p>
      {/if}
      {#if namePreview}
        <p
          id={nameHelpId}
          class="text-sm font-medium text-slate-600 dark:text-zinc-400"
        >
          {namePreview}
        </p>
      {/if}
    </div>
    <TextInput
      label={$t('form.createCommunity.displayName')}
      bind:value={formData.displayName}
      maxlength={COMMUNITY_DISPLAY_NAME_MAX_LENGTH}
      aria-required="true"
      aria-invalid={displayNameMissing ? 'true' : undefined}
      aria-describedby={displayNameMissing ? displayNameErrorId : undefined}
    >
      {#if displayNameMissing}
        <p id={displayNameErrorId} class="text-sm text-red-500">
          {$t('form.createCommunity.displayNameRequired')}
        </p>
      {/if}
    </TextInput>
    <div class="flex flex-col gap-1">
      <MarkdownEditor
        previewButton
        label={$t('form.description')}
        bind:value={formData.description}
        aria-required="true"
        aria-invalid={descriptionError ? 'true' : undefined}
        aria-describedby={descriptionError ? descriptionErrorId : undefined}
      />
      {#if descriptionError}
        <p id={descriptionErrorId} class="text-sm text-red-500">
          {$t(descriptionError)}
        </p>
      {/if}
    </div>

    <Button
      submit
      color="primary"
      size="lg"
      class="mt-2"
      loading={formData.submitting}
      disabled={formData.submitting || limitReached}
    >
      {$t('form.createCommunity.submit')}
    </Button>
  </form>
{/if}
