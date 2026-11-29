/**
 * The system-only reason of the apply-removal/retract-removal pair the AppView
 * logs, with no actor, when a comment moves out of and back into a
 * community's thread.
 */
const reasonSubjectMoved = 'social.coves.moderation.defs#reasonSubjectMoved'

/**
 * The "{{actor}} <verb> a <kind>" sentence for an entry. A system
 * subject-moved entry has no actor, so its sentence has no `{{actor}}`.
 */
export function modlogVerbTextKey(
  action: string,
  kind: 'post' | 'comment' | 'other',
  reason?: string,
): string {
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
      return `routes.modlog.verb.label.${kind}`
    case 'retract-label':
      return `routes.modlog.verb.retractLabel.${kind}`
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
