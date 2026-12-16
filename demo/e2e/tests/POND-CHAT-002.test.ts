// turtle-lock: POND-CHAT-002 ctx=9266c1 s1=eaab10 s2=42fde1 s3=d2c7ba s4=8a99ad s5=42fde1 s6=56941b
import { expect, test } from 'turtle-use'

test.case('POND-CHAT-002', async ({ app, screen, step, device }) => {
  // Every message has the same ids: the one whose text it is, and the time beside it
  const time = screen
    .getByTestId('chat_message')
    .filter({ hasText: 'See you Saturday' })
    .getByTestId('chat_message_time')

  await step(1, async () => {
    await app.launch({ snapshot: 'u01' })
    await expect(screen.getByTestId('tab_discover')).toBeSelected({ timeout: 45_000 })
  })
  await step(2, async () => {
    await screen.getByTestId('tab_messages').tap()
    await expect(screen.getByTestId('messages_title')).toHaveText('Messages')
  })
  await step(3, async () => {
    await screen.getByText('Owen Kessler', { exact: true }).tap()
    await expect(time).toHaveText('09:10')
  })
  await step(4, async () => {
    await device.settings({ timeZone: 'Europe/Paris' })
    await app.launch()
    await expect(screen.getByTestId('tab_discover')).toBeSelected({ timeout: 45_000 })
  })
  await step(5, async () => {
    await screen.getByTestId('tab_messages').tap()
    await expect(screen.getByTestId('messages_title')).toHaveText('Messages')
  })
  await step(6, async () => {
    await screen.getByText('Owen Kessler', { exact: true }).tap()
    await expect(time).toHaveText('01:10')
  })
})
