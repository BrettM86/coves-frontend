<script lang="ts">
  import { dev } from '$app/environment'
  import { page } from '$app/state'
  import { authReturnTarget } from '$lib/app/util/login-url'
  import { env } from '$env/dynamic/public'
  import { coves } from '$lib/api/client.svelte'
  import { t } from '$lib/app/state/i18n'
  import {
    DEFAULT_INSTANCE_URL,
    LINKED_INSTANCE_URL,
  } from '$lib/app/state/instance.svelte'
  import { PUBLIC_INSTANCE_ORIGIN } from '$lib/app/state/instance/domain'
  import {
    signupHandleSuffix,
    turnstileSiteKey,
  } from '$lib/feature/signup/config'
  import {
    PASSWORD_MIN_LENGTH,
    SignupFlow,
    looksLikeEmail,
    resendWaitSeconds,
    type SignupCard,
  } from '$lib/feature/signup/flow.svelte'
  import { navigateDocument } from '$lib/feature/signup/navigate'
  import Turnstile from '$lib/feature/signup/Turnstile.svelte'
  import { Button } from '$lib/ui/kit'
  import {
    AtSign,
    Check,
    Icon,
    KeyRound,
    Lock,
    Mail,
    X,
  } from '$lib/ui/kit/icon'
  import LineField from '$lib/feature/auth/LineField.svelte'

  const params = page.url.searchParams
  const instance = LINKED_INSTANCE_URL ?? DEFAULT_INSTANCE_URL
  const flow = new SignupFlow({
    fetch: (input, init) => fetch(input, init),
    checkAvailability: (handle) => coves().checkHandleAvailability({ handle }),
    navigate: navigateDocument,
    handleSuffix: signupHandleSuffix(env, dev),
    instance,
    instanceOrigin: PUBLIC_INSTANCE_ORIGIN ?? instance,
    redirect: authReturnTarget(params.get('redirect')),
    mobileRedirectUri:
      params.get('mobile') === '1' ? params.get('redirect_uri') : null,
  })
  // Ticks once a second while a Resend cooldown is running.
  let now = $state(Date.now())
  let resendWait = $derived(resendWaitSeconds(flow.codeSentAt, now))
  $effect(() => {
    if (flow.codeSentAt === null) return
    now = Date.now()
    const timer = setInterval(() => {
      now = Date.now()
      if (resendWaitSeconds(flow.codeSentAt, now) === 0) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  })

  // The email format message waits until the field is left once, so it
  // does not flash while the address is still being typed.
  let emailTouched = $state(false)
  let emailInvalid = $derived(
    emailTouched && flow.email.trim() !== '' && !looksLikeEmail(flow.email),
  )

  // The hint stays neutral until something is typed, then shows whether the
  // password is long enough yet.
  let passwordHintState = $derived(
    flow.password === ''
      ? 'idle'
      : flow.password.length < PASSWORD_MIN_LENGTH
        ? 'short'
        : 'ok',
  )

  const titles: Record<SignupCard, string> = {
    1: 'signup.accountTitle',
    2: 'signup.emailTitle',
    3: 'signup.codeTitle',
  }
  let heading: HTMLHeadingElement
  let previousCard: SignupCard = 1
  let resendOpen = $state(false)
  let resendMounted = $state(false)
  $effect(() => {
    if (flow.card === previousCard) return
    previousCard = flow.card
    heading.focus()
  })

  const siteKey = turnstileSiteKey(env, dev)
  $effect(() => () => flow.dispose())

  /** A solved Turnstile token not yet sent; each one is used once. */
  let token = $state<string | null>(null)
  let emailWidget = $state<Turnstile>()
  let resendWidget = $state<Turnstile>()
  /** The card whose Turnstile widget reported it cannot run. */
  let captchaUnavailableCard = $state<SignupCard | null>(null)

  // Each card mounts its own widget, so a token solved on one card is not
  // carried to the next.
  $effect.pre(() => {
    void flow.card
    resendOpen = false
    resendMounted = false
    token = null
    captchaUnavailableCard = null
  })

  $effect.pre(() => {
    if (flow.card !== 3) return
    if (resendOpen) resendMounted = true
    else if (captchaUnavailableCard === 3) {
      // Reopening retries a widget that failed to load.
      resendMounted = false
      captchaUnavailableCard = null
      token = null
    }
  })

  function solved(value: string): void {
    token = value
    captchaUnavailableCard = null
  }

  async function sendCode(widget: Turnstile | undefined): Promise<void> {
    const solved = token
    if (solved === null) return
    token = null
    const card = flow.card
    await flow.requestCode(solved)
    if (flow.card === card && !flow.finished) widget?.reset()
  }

  function submit(action: () => unknown) {
    return (event: SubmitEvent) => {
      event.preventDefault()
      action()
    }
  }

  const availabilityText: Record<string, string> = {
    checking: 'signup.availability.checking',
    available: 'signup.availability.available',
    taken: 'signup.availability.taken',
    unknown: 'signup.availability.unknown',
  }

  const cardClass = 'w-full shrink-0 flex flex-col gap-5'
  const linkClass =
    'font-medium underline underline-offset-4 text-primary-900 dark:text-primary-100'
</script>

<svelte:head>
  <title>{$t(titles[flow.card])} · {$t('signup.title')}</title>
</svelte:head>

{#snippet availabilityMark()}
  {@const state = flow.availability.state}
  {#if state === 'available'}
    <Icon
      src={Check}
      size="20"
      data-mark="available"
      aria-hidden="true"
      class="shrink-0 text-green-700 dark:text-green-400"
    />
  {:else if state === 'taken' || state === 'reserved' || state === 'invalid' || state === 'invalidCharacters' || state === 'tooLong'}
    <Icon
      src={X}
      size="20"
      data-mark="unavailable"
      aria-hidden="true"
      class="shrink-0 text-red-700 dark:text-red-400"
    />
  {/if}
{/snippet}

<!-- The visible field holds only the typed part of the handle, so password
     managers save this full handle as the username instead. It is rendered
     but clipped rather than display:none, because some managers (Proton Pass)
     skip fields that are not rendered. -->
{#snippet savedUsername()}
  <input
    type="text"
    name="handle"
    autocomplete="username"
    value={flow.username.trim() === '' ? '' : flow.handle}
    tabindex="-1"
    aria-hidden="true"
    class="sr-only"
    data-saved-username
  />
{/snippet}

{#snippet alert(card: SignupCard, resend = false)}
  {#if flow.error?.card === card && !!flow.error.resend === resend}
    <div
      role="alert"
      data-error={flow.error.code}
      class="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
    >
      {$t(`signup.error.${flow.error.code}`)}
      {#if flow.error.message}
        <span class="block mt-1">{flow.error.message}</span>
      {/if}
      {#if flow.error.code === 'alreadyRegistered' || flow.error.code === 'setupIncomplete'}
        <a
          href={(flow.error.code === 'setupIncomplete' && flow.signInUrl) ||
            '/login'}
          data-sveltekit-reload
          class="block mt-1 {linkClass}"
        >
          {$t('signup.logIn')}
        </a>
      {/if}
    </div>
  {/if}
  {#if captchaUnavailableCard === card && (card === 3) === resend}
    <div
      role="alert"
      data-error="captchaUnavailable"
      class="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
    >
      {$t('signup.error.captchaUnavailable')}
    </div>
  {/if}
{/snippet}

<div class="max-w-sm w-full mx-auto h-max mt-6 sm:mt-10 flex flex-col gap-4">
  <div class="mb-4 flex flex-col gap-1.5">
    <p
      data-step
      class="text-[13px] font-medium text-slate-600 dark:text-zinc-400"
    >
      {$t('signup.step', { step: flow.card })}
    </p>
    <h1
      bind:this={heading}
      tabindex="-1"
      class="text-2xl font-semibold tracking-tight"
    >
      {$t(titles[flow.card])}
    </h1>
  </div>

  <div class="overflow-hidden">
    <div
      class="flex items-start transition-transform duration-300 motion-reduce:transition-none"
      style:transform="translateX(-{(flow.card - 1) * 100}%)"
    >
      <section
        data-card="1"
        data-active={flow.card === 1}
        inert={flow.card !== 1}
        class={[cardClass, flow.card !== 1 && 'h-0 overflow-hidden']}
      >
        <form
          class="flex flex-col gap-5"
          onsubmit={submit(() => flow.submitAccount())}
        >
          {@render alert(1)}
          <div class="flex flex-col gap-1">
            <LineField
              label={$t('signup.username')}
              name="username"
              icon={AtSign}
              suffix={flow.handleSuffix}
              end={availabilityMark}
              value={flow.username}
              oninput={(event) => flow.setUsername(event.currentTarget.value)}
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              required
            />
            <p class="sr-only">
              {$t('signup.yourHandle')}:
              <span data-handle-preview>{flow.handle}</span>
            </p>
            <p
              data-availability
              data-state={flow.availability.state}
              aria-live="polite"
              class={[
                'text-sm',
                flow.availability.state === 'available' &&
                  'text-green-700 dark:text-green-400',
                (flow.availability.state === 'taken' ||
                  flow.availability.state === 'invalid' ||
                  flow.availability.state === 'invalidCharacters' ||
                  flow.availability.state === 'tooLong' ||
                  flow.availability.state === 'reserved') &&
                  'text-red-700 dark:text-red-400',
              ]}
            >
              {#if flow.availability.state === 'invalidCharacters'}
                {$t('signup.error.handleCharacters', {
                  characters: flow.availability.characters,
                })}
              {:else if flow.availability.state === 'tooLong'}
                {$t('signup.error.handleTooLong')}
              {:else if flow.availability.state === 'invalid'}
                {flow.availability.message || $t('signup.error.handleInvalid')}
              {:else if flow.availability.state === 'reserved'}
                {$t('signup.availability.reservedHandle', {
                  handle: flow.handle,
                })}
              {:else if flow.availability.state === 'taken'}
                {$t('signup.availability.takenHandle', { handle: flow.handle })}
              {:else if flow.availability.state === 'unknown'}
                {$t(availabilityText.unknown)}
              {:else if flow.availability.state !== 'idle'}
                <span class="sr-only">
                  {$t(availabilityText[flow.availability.state])}
                </span>
              {/if}
            </p>
          </div>
          {@render savedUsername()}
          <LineField
            label={$t('signup.password')}
            name="password"
            icon={Lock}
            type="password"
            bind:value={flow.password}
            autocomplete="new-password"
            minlength={PASSWORD_MIN_LENGTH}
            required
          >
            <p
              data-password-hint
              data-state={passwordHintState}
              class={[
                'text-sm',
                passwordHintState === 'idle' &&
                  'text-slate-600 dark:text-zinc-400',
                passwordHintState === 'short' &&
                  'text-red-700 dark:text-red-400',
                passwordHintState === 'ok' &&
                  'text-green-700 dark:text-green-400',
              ]}
            >
              {$t('signup.passwordHint')}
            </p>
          </LineField>
          <Button
            submit
            color="primary"
            size="lg"
            data-action="account-continue"
            disabled={!flow.canContinueAccount || flow.finished}
            loading={flow.busy}
          >
            {$t('signup.continue')}
          </Button>
        </form>
      </section>

      <section
        data-card="2"
        data-active={flow.card === 2}
        inert={flow.card !== 2}
        class={[cardClass, flow.card !== 2 && 'h-0 overflow-hidden']}
      >
        <form
          class="flex flex-col gap-5"
          onsubmit={submit(() => sendCode(emailWidget))}
        >
          {@render alert(2)}
          <LineField
            label={$t('signup.email')}
            name="email"
            icon={Mail}
            type="email"
            bind:value={flow.email}
            autocomplete="email"
            onblur={() => (emailTouched = true)}
            aria-invalid={emailInvalid}
            aria-describedby={emailInvalid
              ? 'signup-email-invalid'
              : 'signup-email-hint'}
            required
          >
            {#if emailInvalid}
              <p
                id="signup-email-invalid"
                role="alert"
                data-email-invalid
                class="text-sm text-red-700 dark:text-red-400"
              >
                {$t('signup.error.emailFormat')}
              </p>
            {:else}
              <p
                id="signup-email-hint"
                class="text-sm text-slate-600 dark:text-zinc-400"
              >
                {$t('signup.emailHint')}
              </p>
            {/if}
          </LineField>
          {#if flow.card === 2}
            <Turnstile
              bind:this={emailWidget}
              {siteKey}
              onToken={solved}
              onExpire={() => (token = null)}
              onError={() => (captchaUnavailableCard = 2)}
            />
          {/if}
          <div class="flex flex-col gap-2">
            <Button
              submit
              color="primary"
              size="lg"
              data-action="email-continue"
              disabled={token === null ||
                !looksLikeEmail(flow.email) ||
                flow.finished}
              loading={flow.busy}
            >
              {$t('signup.continue')}
            </Button>
            <Button
              data-action="email-back"
              size="lg"
              color="tertiary"
              disabled={flow.busy || flow.finished}
              onclick={() => flow.backToAccount()}
            >
              {$t('common.back')}
            </Button>
          </div>
        </form>
      </section>

      <section
        data-card="3"
        data-active={flow.card === 3}
        inert={flow.card !== 3}
        class={[cardClass, flow.card !== 3 && 'h-0 overflow-hidden']}
      >
        <form
          class="flex flex-col gap-5"
          onsubmit={submit(() => flow.submitCode())}
        >
          <div class="flex flex-col gap-1">
            <p class="text-sm text-slate-600 dark:text-zinc-400">
              {$t('signup.codeSentTo', { email: flow.codeSentTo ?? '' })}
            </p>
            <button
              type="button"
              data-action="change-email"
              class="self-start text-sm {linkClass}"
              disabled={flow.busy || flow.finished}
              onclick={() => flow.changeEmail()}
            >
              {$t('signup.changeEmail')}
            </button>
          </div>
          {@render alert(3)}
          {@render savedUsername()}
          <LineField
            label={$t('signup.code')}
            name="code"
            icon={KeyRound}
            bind:value={flow.emailCode}
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength={6}
            required
          />
          <Button
            submit
            color="primary"
            size="lg"
            data-action="code-submit"
            disabled={!flow.canSubmitCode || flow.emailCode.trim().length !== 6}
            loading={flow.busy}
          >
            {$t('signup.createButton')}
          </Button>
          <details
            bind:open={resendOpen}
            class="border-t border-slate-200 dark:border-zinc-800 pt-4"
          >
            <summary
              data-action="resend-help"
              class="cursor-pointer text-sm font-medium"
            >
              {$t('signup.resendHelp')}
            </summary>
            {#if flow.card === 3 && resendMounted}
              <div class="mt-3 flex flex-col items-start gap-3">
                {@render alert(3, true)}
                <p class="text-sm text-slate-600 dark:text-zinc-400">
                  {$t('signup.resendHint')}
                </p>
                <Turnstile
                  bind:this={resendWidget}
                  {siteKey}
                  onToken={solved}
                  onExpire={() => (token = null)}
                  onError={() => (captchaUnavailableCard = 3)}
                />

                <Button
                  data-action="resend"
                  disabled={token === null ||
                    resendWait > 0 ||
                    flow.busy ||
                    flow.finished}
                  onclick={() => sendCode(resendWidget)}
                >
                  {resendWait > 0
                    ? $t('signup.resendIn', {
                        time: `${Math.floor(resendWait / 60)}:${String(resendWait % 60).padStart(2, '0')}`,
                      })
                    : $t('signup.resend')}
                </Button>
              </div>
            {/if}
          </details>
        </form>
      </section>
    </div>
  </div>

  {#if flow.card === 1}
    <p class="text-sm text-center text-slate-600 dark:text-zinc-400">
      {$t('signup.haveAccount')}
      <a href="/login" data-sveltekit-reload class={linkClass}>
        {$t('signup.logIn')}
      </a>
    </p>
    <p
      data-agreement
      class="text-xs text-center text-slate-600 dark:text-zinc-400"
    >
      {$t('signup.agreement.before')}
      <a
        href="/community-guidelines"
        target="_blank"
        rel="noopener noreferrer"
        class={linkClass}
      >
        {$t('signup.agreement.guidelines')}
      </a>
      {$t('signup.agreement.and')}
      <span class="inline-flex">
        <a
          href="/privacy"
          target="_blank"
          rel="noopener noreferrer"
          class={linkClass}
        >
          {$t('signup.agreement.privacy')}
        </a>
        <span>.</span>
      </span>
    </p>
  {/if}
</div>
