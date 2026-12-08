import { describe, expect, it } from 'vitest'
import english from '$lib/app/state/i18n/en.json'
import { modlogReasonTextKey, modlogVerbTextKey } from './entry-text'

function englishValue(key: string | undefined): unknown {
  return key?.split('.').reduce<unknown>((node, segment) => {
    if (typeof node !== 'object' || node === null) return undefined
    return (node as Record<string, unknown>)[segment]
  }, english)
}

describe('modlog entry text', () => {
  it.each([
    ['reasonSpam', 'Spam'],
    ['reasonHarassment', 'Harassment'],
    ['reasonDoxing', 'Doxing'],
    ['reasonIllegalContent', 'Illegal content'],
    ['reasonRuleViolation', 'Rule violation'],
    ['reasonModeratorDiscretion', 'Moderator discretion'],
  ])('B3: %s resolves to %s in English', (token, text) => {
    expect(
      englishValue(
        modlogReasonTextKey(`social.coves.moderation.defs#${token}`),
      ),
    ).toBe(text)
  })

  it('B3: an unknown reason resolves to Other reason while an absent reason has no key', () => {
    expect(
      englishValue(
        modlogReasonTextKey('social.coves.moderation.defs#reasonSomethingNew'),
      ),
    ).toBe('Other reason')
    expect(modlogReasonTextKey(undefined)).toBeUndefined()
  })

  it.each(['post' as const, 'comment' as const, 'other' as const])(
    'B3: an unknown action on a %s resolves to the generic sentence',
    (kind) => {
      expect(englishValue(modlogVerbTextKey('suspend', kind))).toBe(
        '{{actor}} took a moderation action',
      )
    },
  )

  it.each([
    ['post' as const, '{{actor}} removed a post'],
    ['comment' as const, '{{actor}} removed a comment'],
    ['other' as const, '{{actor}} removed content'],
  ])('a community apply-removal on a %s reads as a removal', (kind, text) => {
    expect(englishValue(modlogVerbTextKey('apply-removal', kind))).toBe(text)
  })

  it.each([
    ['post' as const, '{{actor}} ended the removal of a post'],
    ['comment' as const, '{{actor}} ended the removal of a comment'],
    ['other' as const, '{{actor}} ended the removal of content'],
  ])(
    'a community retract-removal on a %s reads as ending a removal',
    (kind, text) => {
      expect(englishValue(modlogVerbTextKey('retract-removal', kind))).toBe(
        text,
      )
    },
  )

  it.each([
    ['apply-removal', "A community's removal of a comment took effect again"],
    ['retract-removal', "A community's removal of a comment stopped applying"],
  ])('a system %s (reasonSubjectMoved) names no actor', (action, text) => {
    const key = modlogVerbTextKey(
      action,
      'comment',
      'social.coves.moderation.defs#reasonSubjectMoved',
    )
    expect(englishValue(key)).toBe(text)
    expect(String(englishValue(key))).not.toContain('{{actor}}')
  })

  it.each([
    ['label', 'post', "A community's NSFW label on a post took effect again"],
    [
      'label',
      'comment',
      "A community's NSFW label on a comment took effect again",
    ],
    ['label', 'other', "A community's NSFW label on content took effect again"],
    [
      'retract-label',
      'post',
      "A community's NSFW label on a post stopped applying",
    ],
    [
      'retract-label',
      'comment',
      "A community's NSFW label on a comment stopped applying",
    ],
    [
      'retract-label',
      'other',
      "A community's NSFW label on content stopped applying",
    ],
  ] as const)(
    'B5: a system %s on a %s (reasonSubjectMoved) reads as the mark moving',
    (action, kind, text) => {
      expect(
        englishValue(
          modlogVerbTextKey(
            action,
            kind,
            'social.coves.moderation.defs#reasonSubjectMoved',
          ),
        ),
      ).toBe(text)
    },
  )

  it('reasonSubjectMoved has its own reason text', () => {
    expect(
      englishValue(
        modlogReasonTextKey('social.coves.moderation.defs#reasonSubjectMoved'),
      ),
    ).toBe('Moved between communities')
  })
})
