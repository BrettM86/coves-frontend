<script lang="ts">
  import { coves } from '$lib/api/client.svelte'
  import type { AtUri, CID } from '$lib/api/coves/types'
  import { XrpcError } from '$lib/api/coves/xrpc'
  import { profile } from '$lib/app/state/auth.svelte'
  import { t } from '$lib/app/state/i18n'
  import { log } from '$lib/app/util/log'
  import { isExpiredSessionError } from '$lib/app/util/session-expired-error'
  import type { LabelOrigin } from '$lib/feature/post/content-labels'
  import { Button, Modal, TextArea } from '$lib/ui/kit'
  import { countNoteGraphemes } from './admin-action'

  interface Props {
    open: boolean
    /** Who applied the label the dialog explains. */
    origin: LabelOrigin
    /**
     * The labelled record version to appeal. The dialog offers the appeal
     * form only when it is given; the caller decides who may appeal.
     */
    subject?: { uri: AtUri; cid: CID }
    /**
     * Where the current version of the subject opens. When given, a
     * SubjectChanged answer links there instead of asking for a reload.
     */
    currentVersionHref?: string
    /** The community behind a community label, when it is known. */
    communityName?: string
    /** The community's home instance, given only when it is hosted elsewhere. */
    communityHomeInstance?: string
  }

  let {
    open = $bindable(),
    origin,
    subject,
    currentVersionHref,
    communityName,
    communityHomeInstance,
  }: Props = $props()

  const MAX_APPEAL_REASON_GRAPHEMES = 2000
  // The backend's limit on the reason, in UTF-8 bytes.
  const MAX_APPEAL_REASON_BYTES = 20000
  const APPEAL_ERRORS = [
    'AppealAlreadyOpen',
    'AlreadyAppealed',
    'NoActiveLabel',
    'SubjectChanged',
    'RateLimitExceeded',
    'NotSubjectAuthor',
    'InvalidRequest',
  ]
  // Community appeal errors with community copy; InvalidRequest is generic.
  const COMMUNITY_APPEAL_ERRORS = ['NoActiveLabel', 'NotSubjectAuthor']

  let reason = $state('')
  let errorKey = $state<string>()
  let submitting = $state(false)
  let submitted = $state(false)
  // NotAppealable: the community is not hosted here or was removed.
  let notAppealable = $state(false)
  let community = $derived(origin === 'community')

  function appealErrorKey(error: unknown): string {
    if (error instanceof XrpcError) {
      if (community && COMMUNITY_APPEAL_ERRORS.includes(error.errorName))
        return `moderation.labelAttribution.communityAppeal.errors.${error.errorName}`
      if (
        APPEAL_ERRORS.includes(error.errorName) &&
        !(community && error.errorName === 'InvalidRequest')
      )
        return `moderation.labelAttribution.appeal.errors.${error.errorName}`
      // The rate limiter can answer 429 without an XRPC error body.
      if (error.status === 429)
        return 'moderation.labelAttribution.appeal.errors.RateLimitExceeded'
    }
    // The transport expired the session; keep the form so the reason is not
    // lost while the author signs in again.
    if (isExpiredSessionError(error) && profile.sessionExpired)
      return 'moderation.labelAttribution.appeal.errors.sessionExpired'
    log.error(
      '[AppealDialog] Appeal failed',
      error instanceof XrpcError
        ? error.errorName
        : error instanceof Error
          ? error.name
          : 'UnknownError',
    )
    return 'moderation.labelAttribution.appeal.errors.generic'
  }

  async function appeal(appealed: { uri: AtUri; cid: CID }): Promise<void> {
    if (submitting) return
    const trimmed = reason.trim()
    if (
      countNoteGraphemes(trimmed) > MAX_APPEAL_REASON_GRAPHEMES ||
      new TextEncoder().encode(trimmed).length > MAX_APPEAL_REASON_BYTES
    ) {
      errorKey = 'moderation.labelAttribution.appeal.errors.reasonTooLong'
      return
    }
    errorKey = undefined
    submitting = true
    try {
      const reasonField = trimmed ? { reason: trimmed } : {}
      if (community)
        await coves().appealCommunityContentLabel({
          subject: { uri: appealed.uri, cid: appealed.cid },
          ...reasonField,
        })
      else
        await coves().createReport({
          reasonType: 'com.atproto.moderation.defs#reasonAppeal',
          subject: {
            $type: 'com.atproto.repo.strongRef',
            uri: appealed.uri,
            cid: appealed.cid,
          },
          ...reasonField,
        })
      submitted = true
    } catch (error) {
      if (
        community &&
        error instanceof XrpcError &&
        error.errorName === 'NotAppealable'
      )
        notAppealable = true
      else errorKey = appealErrorKey(error)
    } finally {
      submitting = false
    }
  }
</script>

<!-- Not dismissable while sending, so the result is not lost. -->
<Modal
  bind:open
  dismissable={!submitting}
  title={$t('moderation.labelAttribution.title')}
>
  <div class="flex flex-col gap-4">
    <p class="text-sm text-slate-600 dark:text-zinc-400">
      {community && communityName
        ? $t('moderation.labelAttribution.communityAppeal.explanation.named', {
            community: communityName,
          })
        : $t(`moderation.labelAttribution.explanation.${origin}`)}
    </p>
    {#if community && communityName && communityHomeInstance}
      <p class="text-sm text-slate-600 dark:text-zinc-400">
        {$t('moderation.labelAttribution.communityAppeal.homeInstance', {
          community: communityName,
          origin: communityHomeInstance,
        })}
      </p>
    {/if}
    {#if subject}
      {@const appealed = subject}
      {#if submitted}
        <p class="text-sm text-slate-900 dark:text-zinc-100" role="status">
          {$t(
            community
              ? 'moderation.labelAttribution.communityAppeal.submitted'
              : 'moderation.labelAttribution.appeal.submitted',
          )}
        </p>
      {:else if notAppealable}
        <p class="text-sm text-slate-900 dark:text-zinc-100" role="status">
          {$t(
            'moderation.labelAttribution.communityAppeal.errors.NotAppealable',
          )}
        </p>
      {:else}
        <div class="flex flex-col gap-2">
          <h2 class="font-medium text-slate-900 dark:text-zinc-100">
            {$t('moderation.labelAttribution.appeal.heading')}
          </h2>
          <p class="text-sm text-slate-600 dark:text-zinc-400">
            {#if !community}
              {$t('moderation.labelAttribution.appeal.description')}
            {:else if communityName}
              {$t(
                'moderation.labelAttribution.communityAppeal.appealDescription.named',
                { community: communityName },
              )}
            {:else}
              {$t(
                'moderation.labelAttribution.communityAppeal.appealDescription.unnamed',
              )}
            {/if}
          </p>
          <TextArea
            label={$t('moderation.labelAttribution.appeal.reason')}
            rows={3}
            disabled={submitting}
            bind:value={reason}
          />
          {#if errorKey === 'moderation.labelAttribution.appeal.errors.SubjectChanged' && currentVersionHref}
            <p class="text-sm text-red-600 dark:text-red-400" role="alert">
              {$t('moderation.labelAttribution.appeal.errors.subjectEdited')}
              <a class="font-medium underline" href={currentVersionHref}>
                {$t('moderation.labelAttribution.appeal.openCurrentVersion')}
              </a>
            </p>
          {:else if errorKey}
            <p class="text-sm text-red-600 dark:text-red-400" role="alert">
              {$t(errorKey)}
            </p>
          {/if}
          <Button
            color="primary"
            size="lg"
            loading={submitting}
            disabled={submitting}
            onclick={() => appeal(appealed)}
          >
            {$t('moderation.labelAttribution.appeal.submit')}
          </Button>
        </div>
      {/if}
    {/if}
  </div>
</Modal>
