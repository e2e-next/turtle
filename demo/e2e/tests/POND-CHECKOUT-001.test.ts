// turtle-lock: POND-CHECKOUT-001 ctx=abef0a s1=eaab10 s2=84f57e s3=ce141b s4=665d35 s5=e454d2 s6=dbf758 s7=dfebe2 s8=be667a s9=04f05e
import { expect, test } from 'turtle-use'

test.case('POND-CHECKOUT-001', async ({ app, screen, step, net }) => {
  const ORDER = 'POST:api.pond.test/orders'
  const submit = screen.getByTestId('checkout_submit')

  await step(1, async () => {
    await app.launch({ snapshot: 'u01' })
    await expect(screen.getByTestId('tab_discover')).toBeSelected({ timeout: 45_000 })
  })
  await step(2, async () => {
    await screen.getByTestId('tab_cart').tap()
    await expect(screen.getByTestId('cart_title')).toHaveText('Cart')
  })
  await step(3, async () => {
    // Checkout is at the foot of the cart, a scroll away for u01 as seeded
    await screen.getByTestId('cart_checkout').scrollIntoView()
    await screen.getByTestId('cart_checkout').tap()
    await expect(screen.getByTestId('checkout_title')).toHaveText('Delivery address')
    await expect(submit).toBeDisabled()
  })
  await step(4, async () => {
    await screen.getByTestId('checkout_name').fill('Nora Whitfield')
  })
  await step(5, async () => {
    await screen.getByTestId('checkout_phone').fill('555-0101')
  })
  await step(6, async () => {
    await screen.getByTestId('checkout_line1').fill('12 Willow Lane')
  })
  await step(7, async () => {
    // City and Postcode have no id: their placeholders find them
    await screen.getByPlaceholder('City', { exact: true }).fill('Portland')
  })
  await step(8, async () => {
    // With a full on-screen keyboard up, Postcode can sit under the Place order bar, so that a tap
    // at its middle lands on the bar and the text goes on into City. A tap on the title, outside
    // the fields, puts the keyboard away first (BACK would leave the page if it were already down)
    await screen.getByTestId('checkout_title').tap()
    await screen.getByPlaceholder('Postcode', { exact: true }).fill('97214')
    await expect(submit).toBeEnabled()
  })
  await step(9, async () => {
    await submit.tap()
    await expect(screen.getByTestId('checkout_error')).toBeVisible()
    await expect(screen.getByTestId('checkout_error_title')).toHaveText(
      "Your order didn't go through",
    )
    await expect(net!.request(ORDER)).toHaveJson({ address: { city: 'Portland' } })
  })
})
