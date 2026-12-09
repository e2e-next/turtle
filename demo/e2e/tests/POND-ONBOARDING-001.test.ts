// turtle-lock: POND-ONBOARDING-001 ctx=c095c7 s1=addf39 s2=b692e4 s3=976fcf
import { expect, test } from 'turtle-use'

// The same ids on Android and iOS: one ts for both
test.case('POND-ONBOARDING-001', async ({ app, screen, step }) => {
  const start = screen.getByTestId('onboarding_start')
  const dialog = screen.getByTestId('onboarding_guidelines_dialog')

  await step(1, async () => {
    await app.launch({ snapshot: 'fresh' })
    await expect(start).toHaveText('Continue with phone', { timeout: 15_000 })
    await expect(screen.getByTestId('onboarding_guidelines')).toHaveText(
      'Read our community guidelines',
    )
  })
  await step(2, async () => {
    await screen.getByTestId('onboarding_guidelines').tap()
    await expect(dialog).toBeVisible()
    await expect(screen.getByTestId('onboarding_guidelines_title')).toHaveText("Pond's guidelines")
  })
  await step(3, async () => {
    await screen.getByTestId('onboarding_guidelines_ok').tap()
    await expect(dialog).toBeHidden()
    await expect(start).toHaveText('Continue with phone')
  })
})
