// The App's interrupt registry: the dialogs that can turn up at any time, a promotion or a rating
// prompt, and what closes each. Every read of the screen checks it, so a case has no code for them;
// npx turtle agents explains it under Interrupts.
import { expect, type Interrupt } from 'turtle-use'

export const interrupts: Interrupt[] = [
  // GET /prompts answers rate_us: true (a scenario turns it on): a bottom sheet over the tabs on
  // each cold start and after signing in, which Not now closes
  {
    name: 'rate-us',
    when: (s) => s.getByTestId('rate_us_dialog'),
    handle: (_, s) => s.getByTestId('rate_us_later').tap(),
  },
  // GET /prompts answers a promo (a scenario sets one): a bottom sheet over the tabs, which BACK
  // closes on Android; iOS has no BACK and its scrim does nothing, so a drag down closes it there,
  // waiting till it has slid away: still in the tree as it goes, it would be handled again
  {
    name: 'promo',
    platform: 'android',
    when: (s) => s.getByTestId('promo_sheet'),
    handle: (_, s) => s.pressButton('BACK'),
  },
  {
    name: 'promo-ios',
    platform: 'ios',
    when: (s) => s.getByTestId('promo_sheet'),
    handle: async (sheet) => {
      await sheet.swipe('down')
      await expect(sheet).toBeHidden()
    },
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
  // iOS asks once per install, with its own alert, on the first arrival at the tabs after signing
  // in (its apostrophe is U+2019)
  {
    name: 'notifications-permission-ios',
    platform: 'ios',
    when: (s) => s.getByText('Don’t Allow'),
    handle: (deny) => deny.tap(),
  },
  // iOS's AutoFill, on an iPhone with a person's own contact card: what it has of theirs, in a
  // bubble under the field being typed in, now and then. The next tap does nothing while it is up,
  // wherever it goes, and the tree has only the bubble's x: an image with the id and label of
  // Apple's symbol, which no image of Pond's has
  {
    name: 'autofill-ios',
    platform: 'ios',
    when: (s) => s.getByTestId('xmark').filter({ hasText: /^Close$/ }),
    handle: (x) => x.tap(),
  },
]
