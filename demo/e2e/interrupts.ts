// The App's interrupt registry: the dialogs that can turn up at any time, a promotion or a rating
// prompt, and what closes each. Every read of the screen checks it, so a case has no code for them;
// npx turtle agents explains it under Interrupts.
import type { Interrupt } from 'turtle-use'

export const interrupts: Interrupt[] = [
  // GET /prompts answers rate_us: true (a scenario turns it on): a bottom sheet over the tabs on
  // each cold start and after signing in, which Not now closes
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
  // Discover's tip the first time the deck shows (remembered on the device, so a fresh install or
  // a snapshot saved before it was seen shows it): a popup alone in the tree, which a tap puts away
  {
    name: 'discover-tip',
    when: (s) => s.getByTestId('discover_tip'),
    handle: (tip) => tip.tap(),
  },
  // Android 13 and up: Pond asks for the notification permission on the first arrival at the tabs
  // after signing in; a cold start from a signed-in snapshot does not ask. Asked again after a
  // refusal (a second sign-in on one install), Android's button is "Don't allow" with another id
  {
    name: 'notifications-permission',
    platform: 'android',
    when: (s) => s.getByText('Allow Pond to send you notifications?'),
    handle: (_, s) =>
      s.getByTestId('permission_deny_button')
        .or(s.getByTestId('permission_deny_and_dont_ask_again_button'))
        .tap(),
  },
]
