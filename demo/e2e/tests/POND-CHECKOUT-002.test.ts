// turtle-lock: POND-CHECKOUT-002 ctx=db74db s1=eaab10 s2=84f57e s3=25e9c3 s4=665d35 s5=e454d2 s6=dbf758 s7=dfebe2 s8=be667a s9=dcb9e1 s10=93a055
import { expect, test } from 'turtle-use'

test.case('POND-CHECKOUT-002', async ({ app, screen, step, net }) => {
  const ORDER = 'POST:api.pond.test/orders'
  const submit = screen.getByTestId('checkout_submit')
  // The first try, by its number in the request log
  let first = 0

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
    await screen.getByPlaceholder('City', { exact: true }).fill('Portland')
  })
  await step(8, async () => {
    await screen.getByPlaceholder('Postcode', { exact: true }).fill('97214')
    await expect(submit).toBeEnabled()
  })
  await step(9, async () => {
    // Longer than the 20 s Pond waits: when Pond gives up, the order still goes on to the server,
    // whose answer has nobody left to reach
    await net!.fault(ORDER, 'delay', { ms: 60_000 })
    await submit.tap()
    await expect(screen.getByTestId('checkout_error_title')).toHaveText(
      "Your order didn't go through",
      { timeout: 40_000 },
    )
    first = (await net!.wait(ORDER))[0]!
    await expect(net!.request(first)).toHaveStatus(201)
  })
  await step(10, async () => {
    await net!.unfault(ORDER)
    await screen.getByTestId('checkout_error_confirm').tap()
    const second = (await net!.wait(ORDER))[0]!

    // Pond never saw this answer: tunnel kept it
    const lost = (await net!.request(first).read())!
    await expect(net!.request(first)).toHaveHeader('idempotency-key', /.+/)
    const key = lost.request.headers['idempotency-key']!
    await expect(net!.request(second)).toHaveHeader('idempotency-key', key)
    await expect(net!.request(second)).toHaveStatus(201)

    const { id } = lost.response!.body as { id: string }
    await expect(screen.getByTestId('checkout_success')).toBeVisible()
    await expect(screen.getByText(new RegExp(`^Order ${id},`))).toBeVisible()
  })
})
