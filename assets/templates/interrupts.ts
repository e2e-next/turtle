// The App's interrupt registry: the dialogs that can turn up at any time, a promotion or a rating
// prompt, and what closes each. Every read of the screen checks it, so a case has no code for them;
// npx turtle agents explains it under Interrupts.
import type { Interrupt } from 'turtle-use'

export const interrupts: Interrupt[] = [
  // {
  //   name: 'rate-us',
  //   when: (s) => s.getByTestId('rate_us_dialog'),
  //   handle: (_, s) => s.getByText('Not now').tap(),
  // },
  // A system dialog is one platform's: platform keeps it off the other. Enable these when the App
  // asks for a permission as it starts. Android's permission prompt:
  // {
  //   name: 'permission-prompt',
  //   platform: 'android',
  //   when: (s) => s.getByTestId('permission_deny_button'),
  //   handle: (deny) => deny.tap(),
  // },
  // iOS's permission alert (its apostrophe is U+2019):
  // {
  //   name: 'permission-alert',
  //   platform: 'ios',
  //   when: (s) => s.getByRole('alert'),
  //   handle: (_, s) => s.getByText('Don’t Allow').tap(),
  // },
]
