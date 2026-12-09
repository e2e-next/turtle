// turtle-lock: POND-LOGIN-002 ctx=f44ba6 s1=c25165 s2=27e39b s3=e454d2 s4=41890e
import { expect, test } from 'turtle-use'

test.case('POND-LOGIN-002', async ({ app, screen, step, net }) => {
  const CODE = 'POST:api.pond.test/auth/code'
  const title = screen.getByTestId('login_phone_title')

  await step(1, async () => {
    await app.launch({ snapshot: 'fresh' })
    await expect(screen.getByTestId('onboarding_start')).toHaveText('Continue with phone', {
      timeout: 15_000,
    })
  })
  await step(2, async () => {
    await screen.getByTestId('onboarding_sign_in').tap()
    await expect(title).toHaveText('Sign in with phone')
  })
  await step(3, async () => {
    await screen.getByTestId('login_phone').fill('555-0101')
  })
  await step(4, async () => {
    await screen.getByTestId('login_get_code').tap()
    await expect(screen.getByTestId('login_error')).toHaveText('Pond had a problem on its side.')
    await expect(title).toHaveText('Sign in with phone')
    await expect(net!.request(CODE)).toHaveJson({ phone: '5550101' })
  })
})
