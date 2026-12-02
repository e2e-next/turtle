// turtle-lock: POND-CHAT-001 ctx=23f0da s1=eaab10 s2=42fde1 s3=1ace3e s4=de23c3 s5=20ea4e
import { expect, test } from 'turtle-use'

test.case('POND-CHAT-001', async ({ app, screen, step, net }) => {
  const TEXT = 'Saturday at ten works for me'
  const SEND = 'POST:api.pond.test/conversations/c01/messages'
  const input = screen.getByTestId('chat_input')
  const send = screen.getByTestId('chat_send')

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
    await expect(screen.getByTestId('chat_name')).toHaveText('Owen Kessler')
    await expect(input).toHaveText('')
    await expect(send).toBeDisabled()
  })
  await step(4, async () => {
    await input.fill(TEXT)
    await expect(send).toBeEnabled()
  })
  await step(5, async () => {
    await send.tap()
    await expect(screen.getByTestId('chat_message_text').last()).toHaveText(TEXT)
    await expect(input).toHaveText('')
    await expect(send).toBeDisabled()
    await expect(net!.request(SEND)).toHaveJson({ text: TEXT })
  })
})
