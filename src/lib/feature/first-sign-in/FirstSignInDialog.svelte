<script lang="ts">
  import { invalidate } from '$app/navigation'
  import { coves } from '$lib/api/client.svelte'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { errorMessage } from '$lib/app/util/error'
  import { log } from '$lib/app/util/log'
  import EmailVerificationStep from '$lib/feature/email-verification/EmailVerificationStep.svelte'
  import { EmailVerificationFlow } from '$lib/feature/email-verification/flow.svelte'
  import { needsEmailVerification } from '$lib/feature/email-verification/needs'
  import AvatarCropper from '$lib/feature/profile-edit/AvatarCropper.svelte'
  import { ProfileFormError } from '$lib/feature/profile-edit/profile-form'
  import { Button, Modal } from '$lib/ui/kit'
  import { UserRound } from '$lib/ui/kit/icon'
  import LineField from '$lib/feature/auth/LineField.svelte'
  import { Upload } from '$lib/ui/kit/icon'
  import { onDestroy, untrack } from 'svelte'
  import { firstSignInProfileInput } from './profile-input'

  interface Props {
    /** The account this flow belongs to. */
    did: string
    open?: boolean
    /** Called with `did` once the flow is over, after any session refresh. */
    onfinished: (did: string) => void
  }

  let { did, open = $bindable(false), onfinished }: Props = $props()
  // The parent's prop moves on to the next account once this dialog is torn
  // down; requests still finishing here belong to the account it opened for.
  const accountDid = untrack(() => did)

  let step = $state<'email' | 'profile'>(
    needsEmailVerification(profile.current) ? 'email' : 'profile',
  )
  let displayName = $state('')
  let avatarFile = $state<File>()
  let avatarPreviewUrl = $state<string>()
  let pendingAvatarFile = $state<File>()
  let avatarInput = $state<HTMLInputElement>()
  let saving = $state(false)
  let saveError = $state<string>()
  // The session refresh waits until the dialog closes: invalidate resets
  // page.state, which would close the Modal under the user.
  let refreshSession = false
  let finishing = false
  /** The email confirm or profile save in flight, which finish() waits for. */
  let pendingRequest: Promise<unknown> | undefined

  function track<T>(request: Promise<T>): Promise<T> {
    pendingRequest = request
    return request
  }

  const flow = new EmailVerificationFlow({
    request: () => coves().requestEmailVerification(),
    // onVerified runs before finish() resumes: the flow awaits this promise
    // before finish() does.
    confirm: (code) => track(coves().confirmEmailVerification(code)),
    onVerified: () => {
      refreshSession = true
      step = 'profile'
    },
  })

  function belongsToViewer(): boolean {
    const viewer = profile.current
    return viewer.type === 'authenticated' && viewer.did === accountDid
  }

  onDestroy(() => {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl)
  })

  function useCroppedAvatar(file: File): void {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl)
    avatarPreviewUrl = URL.createObjectURL(file)
    avatarFile = file
    pendingAvatarFile = undefined
  }

  /** Records the dismissal (complete, skip or close) and ends the flow. */
  async function finish(): Promise<void> {
    if (finishing) return
    finishing = true
    open = false
    await pendingRequest?.catch(() => {})
    if (!belongsToViewer()) return
    try {
      await coves().dismissFirstSignIn()
    } catch (error) {
      log.warn('[firstSignIn] dismiss failed', error)
    }
    if (refreshSession && belongsToViewer()) {
      try {
        await invalidate('app:session')
      } catch (error) {
        log.warn('[firstSignIn] session refresh failed', error)
      }
    }
    onfinished(accountDid)
  }

  async function sendProfile(): Promise<void> {
    const input = await firstSignInProfileInput({ displayName, avatarFile })
    // Preparing the avatar is async; the viewer may have switched accounts.
    if (!input || !belongsToViewer()) return
    await coves().updateProfile(input)
    refreshSession = true
  }

  async function save(): Promise<void> {
    if (saving) return
    saving = true
    saveError = undefined
    try {
      await track(sendProfile())
    } catch (error) {
      if (!belongsToViewer()) return
      saveError =
        error instanceof ProfileFormError
          ? $t(
              error.code === 'avatar-too-large'
                ? 'form.profile.avatarTooLarge'
                : 'form.profile.avatarInvalidType',
            )
          : errorMessage(error)
      return
    } finally {
      saving = false
    }
    if (belongsToViewer()) await finish()
  }
</script>

<Modal
  bind:open
  title={$t('firstSignIn.title')}
  dismissable={!saving && !flow.busy}
  ondismissed={() => void finish()}
>
  <div data-testid="first-sign-in-dialog" class="flex flex-col gap-4">
    {#if step === 'email'}
      <p class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('firstSignIn.emailDescription')}
      </p>
      <EmailVerificationStep {flow} />
      <Button
        color="tertiary"
        disabled={flow.busy}
        onclick={() => (step = 'profile')}
        data-testid="first-sign-in-email-skip"
      >
        {$t('firstSignIn.skipEmail')}
      </Button>
    {:else}
      <form
        data-testid="first-sign-in-profile"
        class="flex flex-col gap-4"
        onsubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <p class="text-sm text-slate-600 dark:text-zinc-400">
          {$t('firstSignIn.profileDescription')}
        </p>
        <LineField
          label={$t('form.profile.displayName')}
          name="display-name"
          icon={UserRound}
          bind:value={displayName}
          placeholder={$t('form.profile.optional')}
          disabled={saving}
          data-testid="first-sign-in-display-name"
        />
        <div class="flex items-center gap-4">
          {#if avatarPreviewUrl}
            <img
              src={avatarPreviewUrl}
              alt={$t('form.profile.avatar')}
              class="size-16 shrink-0 rounded-full object-cover"
            />
          {/if}
          <input
            bind:this={avatarInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={saving}
            data-testid="first-sign-in-avatar-input"
            onchange={(event) => {
              const selected = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (selected) pendingAvatarFile = selected
            }}
            class="sr-only"
          />
          <Button
            size="lg"
            icon={Upload}
            disabled={saving}
            onclick={() => avatarInput?.click()}
          >
            {$t('firstSignIn.changeAvatar')}
          </Button>
        </div>
        {#if saveError}
          <p
            data-testid="first-sign-in-error"
            role="alert"
            class="text-sm text-red-600 dark:text-red-400"
          >
            {saveError}
          </p>
        {/if}
        <div class="flex gap-2">
          <Button
            size="lg"
            class="flex-1"
            disabled={saving}
            onclick={() => void finish()}
            data-testid="first-sign-in-skip"
          >
            {$t('firstSignIn.skip')}
          </Button>
          <Button
            submit
            size="lg"
            color="primary"
            class="flex-1"
            loading={saving}
            disabled={saving}
            data-testid="first-sign-in-save"
          >
            {$t('firstSignIn.save')}
          </Button>
        </div>
      </form>
    {/if}
  </div>
</Modal>

{#if pendingAvatarFile}
  <AvatarCropper
    file={pendingAvatarFile}
    oncancel={() => (pendingAvatarFile = undefined)}
    oncropped={useCroppedAvatar}
  />
{/if}
