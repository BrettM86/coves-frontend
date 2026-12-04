import type { ProfileCardField } from '$lib/feature/profile-card/areas'

/** One card slot to fill, then a review of the finished card. */
export type ProfileStep = ProfileCardField | 'review'

/** The order the welcome dialog fills the profile card in. */
export const profileSteps: readonly ProfileStep[] = [
  'avatar',
  'displayName',
  'description',
  'banner',
  'review',
]

/** The step after `step`; the review is the last and stays put. */
export function nextProfileStep(step: ProfileStep): ProfileStep {
  return profileSteps[profileSteps.indexOf(step) + 1] ?? 'review'
}

/** The step before `step`, or undefined on the first. */
export function previousProfileStep(
  step: ProfileStep,
): ProfileStep | undefined {
  const index = profileSteps.indexOf(step)
  return index > 0 ? profileSteps[index - 1] : undefined
}

/** The card slot a step fills, which the card outlines; none on review. */
export function profileStepField(
  step: ProfileStep,
): ProfileCardField | undefined {
  return step === 'review' ? undefined : step
}

/** 1-based position of a field step, for "Step 2 of 4"; undefined on review. */
export function profileStepNumber(step: ProfileStep): number | undefined {
  return step === 'review' ? undefined : profileSteps.indexOf(step) + 1
}

/** How many field steps there are before the review. */
export const profileFieldStepCount = profileSteps.length - 1
