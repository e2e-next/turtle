// turtle-lock: POND-TABS-001 ctx=0998cf s1=b8ae9b s2=fb8df4 s3=8a92f1 s4=32f5b2 s5=79d3d4
import { expect, test } from 'turtle-use'

test.case('POND-TABS-001', async ({ app, screen, step }) => {
  const tab = (name: string) => screen.getByTestId(`tab_${name}`)

  await step(1, async () => {
    await app.launch({ snapshot: 'u01' })
    await expect(screen.getByTestId('discover_title')).toHaveText('Discover', { timeout: 45_000 })
    await expect(tab('discover')).toBeSelected()
  })
  await step(2, async () => {
    await tab('feed').tap()
    await expect(screen.getByTestId('feed_title')).toHaveText('Feed')
    await expect(tab('feed')).toBeSelected()
  })
  await step(3, async () => {
    await tab('messages').tap()
    await expect(screen.getByTestId('messages_title')).toHaveText('Messages')
    await expect(tab('messages')).toBeSelected()
  })
  await step(4, async () => {
    await tab('cart').tap()
    await expect(screen.getByTestId('cart_title')).toHaveText('Cart')
    await expect(tab('cart')).toBeSelected()
    await expect(tab('cart').getByTestId('tab_badge')).toHaveText('3')
  })
  await step(5, async () => {
    await tab('me').tap()
    await expect(screen.getByTestId('me_title')).toHaveText('Me')
    await expect(tab('me')).toBeSelected()
  })
})
