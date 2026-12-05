import type {
  CommunityRemoval,
  CommunityRemovalCode,
} from '$lib/api/coves/types'

const knownLabels: Record<CommunityRemovalCode, string> = {
  'rule-violation': 'moderation.communityAction.codes.ruleViolation',
  spam: 'moderation.communityAction.codes.spam',
  'off-topic': 'moderation.communityAction.codes.offTopic',
  'illegal-content': 'moderation.communityAction.codes.illegalContent',
  harassment: 'moderation.communityAction.codes.harassment',
  doxing: 'moderation.communityAction.codes.doxing',
  'moderator-discretion':
    'moderation.communityAction.codes.moderatorDiscretion',
  // Never offered in the picker. A ban removes nothing; a removal carries this
  // code only when its remover (another client, or another host's community)
  // chose it.
  'author-banned': 'moderation.communityAction.codes.authorBanned',
}

const codeLabels = new Map<string, string>(Object.entries(knownLabels))

/** The i18n key of a removal code's label; unknown codes read as "Other reason". */
export function communityRemovalCodeLabel(
  code: CommunityRemoval['code'],
): string {
  return codeLabels.get(code) ?? 'moderation.communityAction.codes.other'
}
