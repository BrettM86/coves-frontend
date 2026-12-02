<script lang="ts">
  import { tick } from 'svelte'
  import { goto } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type { CommunityVisibility } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { LOCAL_INSTANCE_DOMAIN } from '$lib/app/state/instance/domain'
  import { communityLink } from '$lib/app/util/links'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import {
    COMMUNITY_DESCRIPTION_MAX_LENGTH,
    COMMUNITY_DISPLAY_NAME_MAX_LENGTH,
    COMMUNITY_NAME_MAX_LENGTH,
    communityNamePreview,
    createCommunityErrorMessage,
    validateCommunityName,
    type CommunityNameError,
  } from './create-community'
  import MarkdownEditor from '$lib/feature/markdown/MarkdownEditor.svelte'
  import Placeholder from '$lib/ui/info/Placeholder.svelte'
  import { Header } from '$lib/ui/layout'
  import { Button, Option, Select, TextInput, toast } from '$lib/ui/kit'
  import { Globe, Lock, MapPin } from '$lib/ui/kit/icon'
  interface Props {
    formtitle?: import('svelte').Snippet
  }

  let { formtitle }: Props = $props()

  let formData = $state({
    name: '',
    displayName: '',
    description: '',
    visibility: 'public' as CommunityVisibility,
    submitting: false,
  })

  const nameErrorKeys: Record<CommunityNameError, string> = {
    required: 'form.createCommunity.nameRequired',
    tooLong: 'form.createCommunity.nameTooLong',
    invalidCharacters: 'form.createCommunity.nameInvalidCharacters',
    reservedPrefix: 'form.createCommunity.nameReservedPrefix',
  }
  const formId = $props.id()
  const nameErrorId = `${formId}-name-error`
  const nameHelpId = `${formId}-name-help`
  const displayNameErrorId = `${formId}-display-name-error`
  const descriptionErrorId = `${formId}-description-error`

  let nameError = $derived(validateCommunityName(formData.name))
  // An empty name is only an error once the viewer has typed or submitted.
  let nameTouched = $state(false)
  let shownNameError = $derived(nameTouched ? nameError : undefined)
  let namePreview = $derived(
    communityNamePreview(formData.name, LOCAL_INSTANCE_DOMAIN),
  )
  let nameElement: HTMLInputElement | undefined = $state()
  // The backend's verdict on the name last submitted, cleared once it changes.
  let takenName: string | undefined = $state()
  let nameTaken = $derived(
    takenName !== undefined && takenName === formData.name,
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

  async function submit() {
    if (formData.submitting) return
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
      visibility: formData.visibility,
    }
    if (
      nameError ||
      submitted.displayName == '' ||
      submitted.description == '' ||
      descriptionTooLong
    )
      return

    formData.submitting = true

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
    class="flex flex-col gap-4 h-full w-full"
  >
    {#if formtitle}{@render formtitle()}{:else}
      <Header>{$t('form.post.community')}</Header>
    {/if}
    <TextInput
      required
      label={$t('form.name')}
      bind:value={formData.name}
      bind:element={nameElement}
      maxlength={COMMUNITY_NAME_MAX_LENGTH}
      aria-invalid={shownNameError || nameTaken ? 'true' : undefined}
      aria-describedby={shownNameError || nameTaken
        ? `${nameErrorId} ${nameHelpId}`
        : nameHelpId}
      oninput={() => {
        nameTouched = true
        formData.name = formData.name.toLowerCase().replaceAll(/[\s_]+/g, '-')
      }}
    >
      {#if shownNameError}
        <p id={nameErrorId} class="text-sm text-red-500">
          {$t(nameErrorKeys[shownNameError])}
        </p>
      {:else if nameTaken}
        <p id={nameErrorId} class="text-sm text-red-500">
          {$t('form.createCommunity.nameTaken')}
        </p>
      {/if}
      <p id={nameHelpId} class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('form.createCommunity.nameHelp')}
        {#if namePreview}
          <span class="block font-medium">{namePreview}</span>
        {/if}
      </p>
    </TextInput>
    <TextInput
      required
      label={$t('form.createCommunity.displayName')}
      bind:value={formData.displayName}
      maxlength={COMMUNITY_DISPLAY_NAME_MAX_LENGTH}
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
        required
        label={$t('form.description')}
        bind:value={formData.description}
        aria-invalid={descriptionError ? 'true' : undefined}
        aria-describedby={descriptionError ? descriptionErrorId : undefined}
      />
      {#if descriptionError}
        <p id={descriptionErrorId} class="text-sm text-red-500">
          {$t(descriptionError)}
        </p>
      {/if}
    </div>

    <Select label="Visibility" class="w-max" bind:value={formData.visibility}>
      <Option icon={Globe} value="public">Public</Option>
      <Option icon={MapPin} value="unlisted">Unlisted</Option>
      <Option icon={Lock} value="private">Private</Option>
    </Select>

    <Button
      submit
      color="primary"
      size="lg"
      class="mt-auto"
      loading={formData.submitting}
      disabled={formData.submitting}
    >
      {$t('form.createCommunity.submit')}
    </Button>
  </form>
{/if}
