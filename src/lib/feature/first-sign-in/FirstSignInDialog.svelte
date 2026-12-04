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
  import { defaultAvatar } from '$lib/app/util/default-avatar'
  import { isImageSourceUrl } from '$lib/api/coves/image-proxy'
  import AvatarPresetPicker from './AvatarPresetPicker.svelte'
  import AvatarCropper from '$lib/feature/profile-edit/AvatarCropper.svelte'
  import {
    ProfileFormError,
    profileFormErrorKey,
  } from '$lib/feature/profile-edit/profile-form'
  import CovesProfileCard from '$lib/feature/profile-card/CovesProfileCard.svelte'
  import type { ProfileCardField } from '$lib/feature/profile-card/areas'
  import { Button, Modal } from '$lib/ui/kit'
  import {
    FileText,
    Icon,
    LayoutGrid,
    Upload,
    UserRound,
  } from '$lib/ui/kit/icon'
  import LineField from '$lib/feature/auth/LineField.svelte'
  import {
    iconClass,
    inputClass,
    labelClass,
    lineClass,
  } from '$lib/feature/auth/line-field'
  import { flushSync, onDestroy, untrack } from 'svelte'
  import { firstSignInProfileInput } from './profile-input'
  import {
    nextProfileStep,
    previousProfileStep,
    profileFieldStepCount,
    profileStepField,
    profileStepNumber,
    type ProfileStep,
  } from './steps'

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

  let step = $state<'email' | 'welcome' | 'profile'>(
    needsEmailVerification(profile.current) ? 'email' : 'welcome',
  )
  let profileStep = $state<ProfileStep>('avatar')
  let previousStep = $derived(previousProfileStep(profileStep))
  let stepNumber = $derived(profileStepNumber(profileStep))
  let account = $derived(
    profile.current.type === 'authenticated' ? profile.current : undefined,
  )
  const assignedAvatar = defaultAvatar(accountDid)
  let avatarSlug = $state(assignedAvatar.slug)
  let avatarTint = $state(assignedAvatar.tint)
  let choosingAvatar = $state(false)
  let accountBanner = $derived(
    account?.banner && isImageSourceUrl(account.banner)
      ? account.banner
      : undefined,
  )
  let displayName = $state('')
  let bio = $state('')
  let avatarFile = $state<File>()
  let avatarPreviewUrl = $state<string>()
  let pendingAvatarFile = $state<File>()
  let avatarInput = $state<HTMLInputElement>()
  let bannerFile = $state<File>()
  let bannerPreviewUrl = $state<string>()
  let pendingBannerFile = $state<File>()
  let bannerInput = $state<HTMLInputElement>()
  let profileForm = $state<HTMLFormElement>()
  let bioInput = $state<HTMLTextAreaElement>()
  let hasEdits = $derived(
    !!(displayName.trim() || bio.trim() || avatarFile || bannerFile),
  )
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
      step = 'welcome'
    },
  })

  function belongsToViewer(): boolean {
    const viewer = profile.current
    return viewer.type === 'authenticated' && viewer.did === accountDid
  }

  onDestroy(() => {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl)
    if (bannerPreviewUrl) URL.revokeObjectURL(bannerPreviewUrl)
  })

  function useAvatar(
    file: File,
    slug = assignedAvatar.slug,
    tint = assignedAvatar.tint,
  ): void {
    avatarSlug = slug
    avatarTint = tint
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl)
    avatarPreviewUrl = URL.createObjectURL(file)
    avatarFile = file
    pendingAvatarFile = undefined
  }

  function useCroppedBanner(file: File): void {
    if (bannerPreviewUrl) URL.revokeObjectURL(bannerPreviewUrl)
    bannerPreviewUrl = URL.createObjectURL(file)
    bannerFile = file
    pendingBannerFile = undefined
  }

  /**
   * Jumps to the step that fills a card slot the viewer clicked. The banner opens
   * the file chooser and text fields take focus while the click is still the
   * current user gesture, which browsers require for both.
   */
  function pickSlot(field: ProfileCardField): void {
    if (saving) return
    flushSync(() => (profileStep = field))
    if (field === 'avatar') choosingAvatar = true
    else if (field === 'banner') bannerInput?.click()
    else if (field === 'description') bioInput?.focus()
    else
      profileForm
        ?.querySelector<HTMLInputElement>('input[name="display-name"]')
        ?.focus()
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
    const input = await firstSignInProfileInput({
      displayName,
      bio,
      avatarFile,
      bannerFile,
    })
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
          ? $t(profileFormErrorKey[error.code])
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
  title={$t(
    step === 'profile' ? 'firstSignIn.customize' : 'firstSignIn.signedIn',
  )}
  dismissable={!saving && !flow.busy && !hasEdits}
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
        onclick={() => (step = 'welcome')}
        data-testid="first-sign-in-email-skip"
      >
        {$t('firstSignIn.skipEmail')}
      </Button>
    {:else if step === 'welcome'}
      <p class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('firstSignIn.welcomePrompt')}
      </p>
      <div
        class="overflow-hidden rounded-xl border-2 border-slate-300 dark:border-zinc-700"
      >
        <CovesProfileCard
          label={$t('firstSignIn.cardLabel')}
          emptyFields="default"
          handle={account?.handle}
          did={account?.did}
          accountAvatar={account?.avatar}
          banner={accountBanner}
        />
      </div>
      <div class="flex flex-wrap gap-2">
        <Button
          size="lg"
          class="grow"
          data-testid="first-sign-in-later"
          onclick={() => void finish()}
        >
          {$t('firstSignIn.later')}
        </Button>
        <Button
          size="lg"
          class="grow"
          color="primary"
          data-testid="first-sign-in-customize"
          onclick={() => (step = 'profile')}
        >
          {$t('firstSignIn.customize')}
        </Button>
      </div>
    {:else}
      <form
        bind:this={profileForm}
        data-testid="first-sign-in-profile"
        data-step={profileStep}
        class="flex flex-col gap-4"
        onsubmit={(event) => {
          event.preventDefault()
          if (profileStep === 'review') void save()
          else profileStep = nextProfileStep(profileStep)
        }}
      >
        <p
          data-testid="first-sign-in-prompt"
          class="text-sm text-slate-600 dark:text-zinc-400"
        >
          {$t(`firstSignIn.${profileStep}Prompt`)}
        </p>
        <div
          class="overflow-hidden rounded-xl border-2 border-slate-300 dark:border-zinc-700"
        >
          <CovesProfileCard
            data-testid="first-sign-in-card"
            class="text-slate-900 dark:text-zinc-100"
            label={$t('firstSignIn.cardLabel')}
            labelAside={stepNumber
              ? $t('firstSignIn.stepCount', {
                  number: stepNumber,
                  count: profileFieldStepCount,
                })
              : undefined}
            emptyFields="default"
            handle={account?.handle}
            did={account?.did}
            accountAvatar={account?.avatar}
            avatar={avatarPreviewUrl}
            banner={bannerPreviewUrl ?? accountBanner}
            displayName={displayName.trim() || undefined}
            bio={bio.trim() || undefined}
            active={profileStepField(profileStep)}
            onpick={pickSlot}
          />
        </div>

        <!-- Always present so a click on a card slot can open the chooser
             from any step, within the same user gesture. -->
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
          tabindex="-1"
          aria-hidden="true"
          class="sr-only"
        />
        <input
          bind:this={bannerInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={saving}
          data-testid="first-sign-in-banner-input"
          onchange={(event) => {
            const selected = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (selected) pendingBannerFile = selected
          }}
          tabindex="-1"
          aria-hidden="true"
          class="sr-only"
        />
        {#if profileStep === 'avatar'}
          <div class="flex flex-col gap-2">
            <Button
              size="lg"
              icon={LayoutGrid}
              disabled={saving}
              onclick={() => (choosingAvatar = true)}
            >
              {$t('firstSignIn.changeAvatar')}
            </Button>
            <Button
              size="lg"
              color="tertiary"
              icon={Upload}
              disabled={saving}
              onclick={() => avatarInput?.click()}
            >
              {$t('firstSignIn.uploadAvatar')}
            </Button>
          </div>
        {:else if profileStep === 'displayName'}
          <LineField
            label={$t('form.profile.displayName')}
            name="display-name"
            icon={UserRound}
            bind:value={displayName}
            placeholder={$t('form.profile.optional')}
            disabled={saving}
            data-testid="first-sign-in-display-name"
          />
        {:else if profileStep === 'description'}
          <div class="flex flex-col gap-1">
            <label for="first-sign-in-bio" class={labelClass}>
              {$t('form.profile.bio')}
            </label>
            <div class="{lineClass} items-start">
              <Icon src={FileText} size="20" class="{iconClass} mt-3" />
              <textarea
                bind:this={bioInput}
                id="first-sign-in-bio"
                name="bio"
                rows="3"
                bind:value={bio}
                placeholder={$t('form.profile.optional')}
                disabled={saving}
                data-testid="first-sign-in-bio"
                class="{inputClass} resize-none"
              ></textarea>
            </div>
          </div>
        {:else if profileStep === 'banner'}
          <Button
            size="lg"
            icon={Upload}
            disabled={saving}
            onclick={() => bannerInput?.click()}
          >
            {$t(
              bannerFile
                ? 'firstSignIn.replaceBanner'
                : 'firstSignIn.chooseBanner',
            )}
          </Button>
        {/if}

        {#if saveError}
          <p
            data-testid="first-sign-in-error"
            role="alert"
            class="text-sm text-red-600 dark:text-red-400"
          >
            {saveError}
          </p>
        {/if}
        <div class="flex flex-wrap gap-2">
          <Button
            size="lg"
            color="tertiary"
            disabled={saving}
            onclick={() => void finish()}
            data-testid="first-sign-in-skip"
          >
            {$t(hasEdits ? 'firstSignIn.discard' : 'firstSignIn.later')}
          </Button>
          {#if previousStep}
            <Button
              size="lg"
              color="tertiary"
              class="flex-1"
              disabled={saving}
              onclick={() => {
                if (previousStep) profileStep = previousStep
              }}
              data-testid="first-sign-in-back"
            >
              {$t('firstSignIn.back')}
            </Button>
          {/if}
          {#if profileStep === 'review'}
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
          {:else}
            <Button
              submit
              size="lg"
              color="primary"
              class="flex-1"
              disabled={saving}
              data-testid="first-sign-in-next"
            >
              {$t('firstSignIn.next')}
            </Button>
          {/if}
        </div>
      </form>
    {/if}
  </div>
</Modal>

{#if choosingAvatar}
  <AvatarPresetPicker
    initialSlug={avatarSlug}
    initialTint={avatarTint}
    oncancel={() => (choosingAvatar = false)}
    onapply={(file, slug, tint) => {
      useAvatar(file, slug, tint)
      choosingAvatar = false
    }}
  />
{/if}

{#if pendingAvatarFile}
  <AvatarCropper
    file={pendingAvatarFile}
    oncancel={() => (pendingAvatarFile = undefined)}
    oncropped={useAvatar}
  />
{/if}

{#if pendingBannerFile}
  <AvatarCropper
    kind="banner"
    file={pendingBannerFile}
    oncancel={() => (pendingBannerFile = undefined)}
    oncropped={useCroppedBanner}
  />
{/if}
