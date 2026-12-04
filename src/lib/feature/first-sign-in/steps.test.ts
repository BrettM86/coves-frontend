import { describe, expect, it } from 'vitest'
import {
  nextProfileStep,
  previousProfileStep,
  profileFieldStepCount,
  profileStepField,
  profileStepNumber,
  profileSteps,
} from './steps'

describe('first-sign-in profile steps', () => {
  it('fills avatar, display name, bio and banner, then reviews', () => {
    expect(profileSteps).toEqual([
      'avatar',
      'displayName',
      'description',
      'banner',
      'review',
    ])
    expect(profileFieldStepCount).toBe(4)
  })

  it('moves forward one step at a time and stays on the review', () => {
    expect(nextProfileStep('avatar')).toBe('displayName')
    expect(nextProfileStep('displayName')).toBe('description')
    expect(nextProfileStep('description')).toBe('banner')
    expect(nextProfileStep('banner')).toBe('review')
    expect(nextProfileStep('review')).toBe('review')
  })

  it('moves back one step, with nothing before the avatar', () => {
    expect(previousProfileStep('avatar')).toBeUndefined()
    expect(previousProfileStep('displayName')).toBe('avatar')
    expect(previousProfileStep('description')).toBe('displayName')
    expect(previousProfileStep('banner')).toBe('description')
    expect(previousProfileStep('review')).toBe('banner')
  })

  it('outlines the slot each field step fills and none on the review', () => {
    expect(profileStepField('avatar')).toBe('avatar')
    expect(profileStepField('displayName')).toBe('displayName')
    expect(profileStepField('description')).toBe('description')
    expect(profileStepField('banner')).toBe('banner')
    expect(profileStepField('review')).toBeUndefined()
  })

  it('numbers the field steps from 1 and leaves the review unnumbered', () => {
    expect(profileSteps.map(profileStepNumber)).toEqual([1, 2, 3, 4, undefined])
  })
})
