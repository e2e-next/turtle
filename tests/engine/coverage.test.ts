// A test for tsc, not for node: `npm run typecheck` checks it, and npm test only finds it empty.
// Each @ts-expect-error has to meet an error, or tsc reports the directive as unused. So this file
// type-checks only while coverage.ts fails on an upstream member nobody has looked at.
import type { Locator as MwLocator, Screen as MwScreen } from '@mobilewright/core'
import type { ViewNode as MwViewNode } from '@mobilewright/protocol'
import type {
  Covered,
  LocatorNotExposed,
  ScreenNotExposed,
  Uncovered,
} from '../../src/engine/coverage.ts'
import type { Locator, Screen, ViewNode } from '../../src/engine/types.ts'

/** What a Mobilewright upgrade that adds a method looks like */
type NewMethod<T> = T & { tapTwice(): Promise<void> }
/** And one that adds a field */
type NewField<T> = T & { contentDescription?: string }

// @ts-expect-error a new Locator method is neither in the façade nor left out on purpose
export type LocatorUpgrade = Covered<Uncovered<NewMethod<MwLocator>, Locator, LocatorNotExposed>>
// @ts-expect-error a new Screen method, the same
export type ScreenUpgrade = Covered<Uncovered<NewMethod<MwScreen>, Screen, ScreenNotExposed>>
// @ts-expect-error a new ViewNode field, the same
export type ViewNodeUpgrade = Covered<Uncovered<NewField<MwViewNode>, ViewNode, never>>
