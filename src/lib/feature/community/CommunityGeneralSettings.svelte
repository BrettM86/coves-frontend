<script lang="ts">
  import { invalidateAll } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import type {
    CommunityContentWarning,
    CommunityViewDetailed,
  } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile as authProfile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import { feeds } from '$lib/feature/feeds/feed.svelte'
  import {
    Button,
    Label,
    Option,
    Select,
    TextArea,
    TextInput,
    toast,
  } from '$lib/ui/kit'
  import { Globe, Lock, MapPin, Upload } from '$lib/ui/kit/icon'
  import { onDestroy } from 'svelte'
  import {
    COMMUNITY_DESCRIPTION_LIMIT,
    COMMUNITY_DISPLAY_NAME_LIMIT,
    CommunitySettingsFormError,
    communityImageProblem,
    communitySettingsChanged,
    communityUpdateInput,
    countGraphemes,
    initialCommunitySettings,
    type CommunityImageKind,
    type CommunityImageProblem,
    type CommunitySettingsValues,
  } from './community-settings-form'

  interface Props {
    community: CommunityViewDetailed
  }

  let { community }: Props = $props()

  // Seed once so a reload cannot erase an edit that is already in progress;
  // a successful save moves the baseline to what was saved.
  // svelte-ignore state_referenced_locally
  let initial: CommunitySettingsValues = $state(
    initialCommunitySettings(community),
  )
  // svelte-ignore state_referenced_locally
  let values: CommunitySettingsValues = $state(
    initialCommunitySettings(community),
  )
  let saving = $state(false)
  let failure: 'no-longer-allowed' | 'failed' | undefined = $state()
  let previews: Partial<Record<CommunityImageKind, string>> = $state({})
  let inputs: Partial<Record<CommunityImageKind, HTMLInputElement>> = $state({})
  // A rejected pick is not kept, so it cannot block saving other edits.
  let imageProblems: Partial<
    Record<CommunityImageKind, CommunityImageProblem>
  > = $state({})

  const contentWarnings: {
    value: CommunityContentWarning
    labelKey: string
  }[] = [
    { value: 'nsfw', labelKey: 'community.general.contentWarnings.nsfw' },
    {
      value: 'violence',
      labelKey: 'community.general.contentWarnings.violence',
    },
    {
      value: 'spoilers',
      labelKey: 'community.general.contentWarnings.spoilers',
    },
  ]

  const imageProblemKeys: Record<
    CommunityImageKind,
    Record<CommunityImageProblem, string>
  > = {
    avatar: {
      'invalid-type': 'community.general.imageInvalidType',
      'too-large': 'community.general.avatarTooLarge',
    },
    banner: {
      'invalid-type': 'community.general.imageInvalidType',
      'too-large': 'community.general.bannerTooLarge',
    },
  }

  const displayNameCount = $derived(countGraphemes(values.displayName))
  const descriptionCount = $derived(countGraphemes(values.description))
  const displayNameTooLong = $derived(
    displayNameCount > COMMUNITY_DISPLAY_NAME_LIMIT,
  )
  const descriptionTooLong = $derived(
    descriptionCount > COMMUNITY_DESCRIPTION_LIMIT,
  )
  // The backend keeps the existing warnings when sent an empty list, so
  // clearing them all would report a save that did not happen.
  const contentWarningsCleared = $derived(
    initial.contentWarnings.length > 0 && values.contentWarnings.length === 0,
  )
  const canSave = $derived(
    !saving &&
      !displayNameTooLong &&
      !descriptionTooLong &&
      !contentWarningsCleared &&
      communitySettingsChanged(initial, values),
  )

  function setPreview(kind: CommunityImageKind, file: File | undefined): void {
    const previous = previews[kind]
    if (previous) URL.revokeObjectURL(previous)
    previews[kind] =
      file && !communityImageProblem(kind, file)
        ? URL.createObjectURL(file)
        : undefined
  }

  function pick(kind: CommunityImageKind, input: HTMLInputElement): void {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const problem = communityImageProblem(kind, file)
    imageProblems[kind] = problem
    // A rejected pick also drops an earlier valid one, so the form never
    // saves an image other than the one the user last chose.
    const kept = problem ? undefined : file
    if (kind === 'avatar') values.avatarFile = kept
    else values.bannerFile = kept
    setPreview(kind, kept)
  }

  onDestroy(() => {
    for (const url of Object.values(previews)) {
      if (url) URL.revokeObjectURL(url)
    }
  })

  function errorName(error: unknown): string {
    if (error instanceof XrpcError) return error.errorName
    if (error instanceof Error) return error.name
    return 'UnknownError'
  }

  async function reload(): Promise<void> {
    try {
      await invalidateAll()
    } catch (error) {
      log.error('[community] settings reload failed', errorName(error))
    }
  }

  async function save(): Promise<void> {
    if (!canSave) return
    saving = true
    failure = undefined
    const submitted: CommunitySettingsValues = {
      ...values,
      contentWarnings: [...values.contentWarnings],
    }

    let saved = false
    try {
      await coves().updateCommunity(
        await communityUpdateInput(community.did, initial, submitted),
      )
      saved = true
      initial = {
        ...submitted,
        avatarFile: undefined,
        bannerFile: undefined,
      }
      if (values.avatarFile === submitted.avatarFile) {
        values.avatarFile = undefined
        setPreview('avatar', undefined)
      }
      if (values.bannerFile === submitted.bannerFile) {
        values.bannerFile = undefined
        setPreview('banner', undefined)
      }
      toast({ content: $t('community.general.saved'), type: 'success' })
      feeds.delete('/c/[handle=handle]')
    } catch (error) {
      if (error instanceof CommunitySettingsFormError) {
        // A rejected image is never stored; this only guards a
        // file that changed between the check and the encode.
        failure = 'failed'
        return
      }
      if (
        error instanceof XrpcError &&
        (error.errorName === 'Forbidden' || error.errorName === 'NotAuthorized')
      ) {
        failure = 'no-longer-allowed'
        // Losing the role redirects away from this form; the toast survives.
        toast({ content: $t('community.general.notAuthorized'), type: 'error' })
        await reload()
        return
      }
      if (
        error instanceof XrpcError &&
        error.status === 413 &&
        (submitted.avatarFile || submitted.bannerFile)
      ) {
        // The proxy's body limit rejected the encoded images. They are
        // dropped like a rejected pick, so a resave does not repeat it.
        if (submitted.avatarFile) imageProblems.avatar = 'too-large'
        if (submitted.bannerFile) imageProblems.banner = 'too-large'
        if (
          submitted.avatarFile &&
          values.avatarFile === submitted.avatarFile
        ) {
          values.avatarFile = undefined
          setPreview('avatar', undefined)
        }
        if (
          submitted.bannerFile &&
          values.bannerFile === submitted.bannerFile
        ) {
          values.bannerFile = undefined
          setPreview('banner', undefined)
        }
        return
      }
      if (isExpiredSessionError(error) && authProfile.sessionExpired) return
      log.error('[community] settings update failed', errorName(error))
      failure = 'failed'
    } finally {
      saving = false
    }
    if (saved) await reload()
  }
</script>

{#snippet imageField(
  kind: CommunityImageKind,
  label: string,
  current: string | undefined,
  problem: CommunityImageProblem | undefined,
)}
  {@const shown = previews[kind] ?? current}
  {@const picked = kind === 'avatar' ? values.avatarFile : values.bannerFile}
  <div class="flex flex-col gap-2">
    <Label for={`community-${kind}`} text={label} />
    {#if shown}
      <img
        src={shown}
        alt=""
        class={kind === 'avatar'
          ? 'size-20 rounded-full object-cover'
          : 'aspect-[3/1] w-full max-w-lg rounded-xl object-cover'}
      />
    {/if}
    <input
      id={`community-${kind}`}
      bind:this={inputs[kind]}
      type="file"
      accept="image/png,image/jpeg,image/webp"
      disabled={saving}
      aria-describedby={problem ? `community-${kind}-problem` : undefined}
      class="sr-only"
      onchange={(event) => pick(kind, event.currentTarget)}
    />
    <div class="flex flex-wrap items-center gap-2">
      <Button
        icon={Upload}
        disabled={saving}
        onclick={() => inputs[kind]?.click()}
      >
        {$t('form.post.selectFile')}
      </Button>
      {#if picked}
        <span
          class="min-w-0 break-all text-sm text-slate-600 dark:text-zinc-400"
        >
          {picked.name}
        </span>
      {/if}
    </div>
    {#if problem}
      <p
        id={`community-${kind}-problem`}
        role="alert"
        class="text-sm text-red-600 dark:text-red-400"
      >
        {$t(imageProblemKeys[kind][problem])}
      </p>
    {/if}
  </div>
{/snippet}

<form
  class="flex max-w-2xl flex-col gap-5 py-4"
  onsubmit={(event) => {
    event.preventDefault()
    save()
  }}
>
  <div class="flex flex-col gap-1">
    <TextInput
      id="community-display-name"
      label={$t('community.general.displayName')}
      bind:value={values.displayName}
      disabled={saving}
      aria-invalid={displayNameTooLong || undefined}
      class="text-base sm:text-sm"
    />
    {#if displayNameTooLong}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t('community.general.displayNameTooLong', {
          count: displayNameCount,
        })}
      </p>
    {/if}
  </div>

  <div class="flex flex-col gap-1">
    <TextArea
      id="community-description"
      label={$t('community.general.description')}
      bind:value={values.description}
      rows={5}
      disabled={saving}
      aria-invalid={descriptionTooLong || undefined}
      class="text-base sm:text-sm"
    />
    {#if descriptionTooLong}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t('community.general.descriptionTooLong', {
          count: descriptionCount,
        })}
      </p>
    {/if}
  </div>

  {@render imageField(
    'avatar',
    $t('community.general.avatar'),
    community.avatar,
    imageProblems.avatar,
  )}
  {@render imageField(
    'banner',
    $t('community.general.banner'),
    community.banner,
    imageProblems.banner,
  )}

  <Select
    label={$t('community.general.visibility.label')}
    bind:value={values.visibility}
    disabled={saving}
  >
    <Option icon={Globe} value="public">
      {$t('community.general.visibility.public')}
    </Option>
    <Option icon={MapPin} value="unlisted">
      {$t('community.general.visibility.unlisted')}
    </Option>
    <Option icon={Lock} value="private">
      {$t('community.general.visibility.private')}
    </Option>
  </Select>

  <fieldset class="flex flex-col gap-2">
    <legend class="mb-2 text-sm font-medium text-slate-900 dark:text-zinc-100">
      {$t('community.general.contentWarnings.label')}
    </legend>
    <div class="flex flex-wrap gap-2">
      {#each contentWarnings as warning (warning.value)}
        <label
          class="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-zinc-800"
        >
          <input
            type="checkbox"
            value={warning.value}
            bind:group={values.contentWarnings}
            disabled={saving}
            class="accent-primary-900 dark:accent-primary-100"
          />
          <span class="text-sm">{$t(warning.labelKey)}</span>
        </label>
      {/each}
    </div>
    {#if contentWarningsCleared}
      <p role="alert" class="text-sm text-red-600 dark:text-red-400">
        {$t('community.general.contentWarningsCannotClear')}
      </p>
    {/if}
  </fieldset>

  <label
    class="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-zinc-800"
  >
    <input
      type="checkbox"
      bind:checked={values.allowExternalDiscovery}
      disabled={saving}
      class="accent-primary-900 dark:accent-primary-100"
    />
    <span class="text-sm">
      {$t('community.general.allowExternalDiscovery')}
    </span>
  </label>

  {#if failure}
    <p role="alert" class="text-sm text-red-600 dark:text-red-400">
      {$t(
        failure === 'no-longer-allowed'
          ? 'community.general.notAuthorized'
          : 'community.general.failed',
      )}
    </p>
  {/if}

  <div class="flex">
    <Button
      submit
      size="lg"
      color="primary"
      loading={saving}
      disabled={!canSave}
    >
      {$t('community.general.save')}
    </Button>
  </div>
</form>
