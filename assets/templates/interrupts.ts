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
]
