// The App's interrupt registry: the dialogs that can turn up at any time, a promotion or a rating
// prompt, and what closes each. Every read of the screen checks it, so a case has no code for them;
// npx turtle agents explains it under Interrupts.
import type { Interrupt } from 'turtle-use'

export const interrupts: Interrupt[] = [
  // GET /prompts answers rate_us: true (a scenario turns it on): Pond asks on each cold start and
  // after signing in, and Not now closes it
  {
    name: 'rate-us',
    when: (s) => s.getByTestId('rate_us_dialog'),
    handle: (_, s) => s.getByTestId('rate_us_later').tap(),
  },
  // GET /prompts answers a promo (a scenario sets one): a bottom sheet over the tabs, which BACK
  // closes
  {
    name: 'promo',
    when: (s) => s.getByTestId('promo_sheet'),
    handle: (_, s) => s.pressButton('BACK'),
  },
  // Android 13 and up: Pond asks for the notification permission on the first arrival at the tabs
  // after signing in; a cold start from a signed-in snapshot does not ask
  {
    name: 'notifications-permission',
    when: (s) => s.getByText('Allow Pond to send you notifications?'),
    handle: (_, s) => s.getByTestId('permission_deny_button').tap(),
  },
]
