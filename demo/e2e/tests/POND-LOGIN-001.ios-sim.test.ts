// turtle-lock: POND-LOGIN-001 ctx=c095c7 s1=c25165 s2=27e39b s3=c691c4
import { expect, test } from 'turtle-use'

// iOS's: no BACK button, the system's back is a swipe in from the left edge, which Pond keeps on
// with its navigation bar hidden
test.case('POND-LOGIN-001', async ({ app, screen, step }) => {
  const start = screen.getByTestId('onboarding_start')

  await step(1, async () => {
    await app.launch({ snapshot: 'fresh' })
    await expect(start).toHaveText('Continue with phone', { timeout: 15_000 })
  })
  await step(2, async () => {
    await screen.getByTestId('onboarding_sign_in').tap()
    await expect(screen.getByTestId('login_phone_title')).toHaveText('Sign in with phone')
  })
  await step(3, async () => {
    await screen.swipe('right', { startX: 1 })
    await expect(start).toHaveText('Continue with phone')
  })
})
