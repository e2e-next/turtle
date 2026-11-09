// A synthetic interrupt registry, exported as an App's interrupts.ts exports its own
import type { Interrupt } from '../../src/engine/types.ts'

export const interrupts: Interrupt[] = [
  {
    name: 'rate-us',
    when: (screen) => screen.getByText('Not now'),
    handle: (locator) => locator.tap(),
  },
  {
    name: 'promo',
    when: (screen) => screen.getByTestId('promo_container'),
    handle: (_, screen) => screen.pressButton('BACK'),
  },
]
