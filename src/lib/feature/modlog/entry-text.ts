import type { ModlogSubjectKind } from './subject'

/**
 * The system-only reason of the apply-removal/retract-removal and
 * label/retract-label pairs the AppView logs, with no actor, when a comment
 * moves out of and back into a community's thread.
 */
const reasonSubjectMoved = 'social.coves.moderation.defs#reasonSubjectMoved'

/** A role-specific sentence key segment, or `generic` for any other role. */
function roleSegment(
  role: string | undefined,
  named: readonly string[],
): string {
  return role !== undefined && named.includes(role) ? role : 'generic'
}

/**
 * The "{{actor}} <verb> a <kind>" sentence for an entry. A system
 * subject-moved entry has no actor, so its sentence has no `{{actor}}`.
 * Account and roster sentences also carry `{{account}}`, and `{{community}}`
 * when `community` is true (the entry names its community).
 */
export function modlogVerbTextKey(
  action: string,
  kind: ModlogSubjectKind,
  reason?: string,
  context: { role?: string; community: boolean } = { community: false },
): string {
  switch (action) {
    case 'ban-server':
      return 'routes.modlog.verb.banServer'
    case 'unban-server':
      return 'routes.modlog.verb.unbanServer'
    case 'grant-role':
      return context.community
        ? `routes.modlog.verb.grantRole.${roleSegment(context.role, ['moderator', 'owner'])}`
        : 'routes.modlog.verb.unknown'
    case 'remove-role':
      return context.community
        ? `routes.modlog.verb.removeRole.${roleSegment(context.role, ['moderator', 'owner'])}`
        : 'routes.modlog.verb.unknown'
    case 'transfer-ownership':
      // The role is the one given to the new owner.
      return context.community
        ? `routes.modlog.verb.transferOwnership.${roleSegment(context.role, ['owner'])}`
        : 'routes.modlog.verb.unknown'
  }
  if (kind === 'account') {
    // A community-scope removal of an account is a ban from that community.
    // An instance-scope `at://<did>` subject may be an account or a community
    // (the public log carries no subject kind), so it gets neutral wording.
    switch (action) {
      case 'remove':
        return context.community
          ? 'routes.modlog.verb.ban'
          : 'routes.modlog.verb.remove.account'
      case 'restore':
        return context.community
          ? 'routes.modlog.verb.unban'
          : 'routes.modlog.verb.restore.account'
      default:
        return 'routes.modlog.verb.unknown'
    }
  }
  switch (action) {
    case 'apply-removal':
      return reason === reasonSubjectMoved
        ? `routes.modlog.verb.applyRemovalMoved.${kind}`
        : `routes.modlog.verb.remove.${kind}`
    case 'retract-removal':
      return reason === reasonSubjectMoved
        ? `routes.modlog.verb.retractRemovalMoved.${kind}`
        : `routes.modlog.verb.retractRemoval.${kind}`
    case 'remove':
      return `routes.modlog.verb.remove.${kind}`
    case 'restore':
      return `routes.modlog.verb.restore.${kind}`
    case 'label':
      return reason === reasonSubjectMoved
        ? `routes.modlog.verb.labelMoved.${kind}`
        : `routes.modlog.verb.label.${kind}`
    case 'retract-label':
      return reason === reasonSubjectMoved
        ? `routes.modlog.verb.retractLabelMoved.${kind}`
        : `routes.modlog.verb.retractLabel.${kind}`
    default:
      return 'routes.modlog.verb.unknown'
  }
}

export function modlogReasonTextKey(reason?: string): string | undefined {
  if (!reason) return undefined

  switch (reason) {
    case 'social.coves.moderation.defs#reasonSpam':
      return 'routes.modlog.reason.spam'
    case 'social.coves.moderation.defs#reasonHarassment':
      return 'routes.modlog.reason.harassment'
    case 'social.coves.moderation.defs#reasonDoxing':
      return 'routes.modlog.reason.doxing'
    case 'social.coves.moderation.defs#reasonIllegalContent':
      return 'routes.modlog.reason.illegalContent'
    case 'social.coves.moderation.defs#reasonRuleViolation':
      return 'routes.modlog.reason.ruleViolation'
    case 'social.coves.moderation.defs#reasonModeratorDiscretion':
      return 'routes.modlog.reason.moderatorDiscretion'
    case reasonSubjectMoved:
      return 'routes.modlog.reason.subjectMoved'
    default:
      return 'routes.modlog.reason.other'
  }
}

/** The placeholder for an entry whose subject the public log withholds. */
export function modlogWithheldTextKey(reason?: string): string {
  switch (reason) {
    case 'social.coves.moderation.defs#reasonDoxing':
      return 'routes.modlog.withheld.doxing'
    case 'social.coves.moderation.defs#reasonIllegalContent':
      return 'routes.modlog.withheld.illegalContent'
    default:
      return 'routes.modlog.withheld.other'
  }
}
