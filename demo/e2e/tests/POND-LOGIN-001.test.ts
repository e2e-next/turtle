// turtle-lock: POND-LOGIN-001 ctx=c095c7 s1=c25165 s2=27e39b s3=c691c4
import { expect, test } from 'turtle-use'

// Android's: the system's back is the BACK button. iOS has its own, POND-LOGIN-001.ios-sim.test.ts
test.case('POND-LOGIN-001', async ({ app, screen, step }) => {
  const start = screen.getByTestId('onboarding_start')

  await step(1, async () => {
    await app.launch({ snapshot: 'fresh' })
    await expect(start).toHaveText('Continue with phone', { timeout: 15_000 })
  })
  await step(2, async () => {
    await screen.getByTestId('onboarding_sign_in').tap()
    await expect(screen.getByTestId('login_phone_title')).toHaveText('Sign in with phone')
    await expect(screen.getByTestId('login_phone')).toBeFocused()
  })
  await step(3, async () => {
    // The phone field takes focus as the page opens, and the keyboard comes up with it: the first
    // BACK puts the keyboard away, as a person's does, and the second goes back
    await screen.pressButton('BACK')
    await expect(screen.getByTestId('login_phone_title')).toBeVisible()
    await screen.pressButton('BACK')
    await expect(start).toHaveText('Continue with phone')
  })
})
