// A synthetic interrupt registry, exported as an App's interrupts.ts exports its own, after two of
// Pond's prompts: the rating dialog, which its "Not now" closes, and the promotion sheet, which
// BACK closes
import type { Interrupt } from '../../src/engine/types.ts'

export const interrupts: Interrupt[] = [
  {
    name: 'rate-us',
    when: (screen) => screen.getByText('Not now'),
    handle: (locator) => locator.tap(),
  },
  {
    name: 'promo',
    when: (screen) => screen.getByTestId('promo_sheet'),
    handle: (_, screen) => screen.pressButton('BACK'),
  },
]
