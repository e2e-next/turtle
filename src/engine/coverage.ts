// The compile-time check that the façade keeps up with Mobilewright (A§4.1, B§8.6). Every public
// member of Mobilewright's Locator, Screen and ViewNode is either in the façade or left out below,
// on purpose and with a reason. An upgrade that brings a new one fails `npm run typecheck` with its
// name, "Type '"tapTwice"' does not satisfy the constraint 'never'", until it is wrapped or listed.
// Types only: nothing here runs.
import type { Locator as MwLocator, Screen as MwScreen } from '@mobilewright/core'
import type { ViewNode as MwViewNode } from '@mobilewright/protocol'
import type { Locator, Screen, ViewNode } from './types.ts'

/** What Upstream has that neither the façade has nor the list leaves out. The list may only name
 *  members Upstream has, so a name upstream dropped cannot stay on it */
export type Uncovered<Upstream, Facade, NotExposed extends keyof Upstream> = Exclude<
  keyof Upstream,
  keyof Facade | NotExposed
>

/** Compiles for never only: anything else is an error that spells it out */
export type Covered<T extends never> = T

export type LocatorNotExposed =
  // Raw platform type names; getByRole is the portable one
  | 'getByType'
  // Past the subset cases need (A§6.1)
  | 'and'
  | 'all'
  | 'doubleTap'
  | 'check'
  | 'uncheck'
  | 'setChecked'
  // In the façade as scrollIntoView, A§6.1's name
  | 'scrollIntoViewIfNeeded'
  // Waiting is expect's (A§4.1); count() and isVisible() read the screen as it is
  | 'exists'
  | 'waitFor'
  // Mobilewright's wiring into Playwright's steps and expect
  | '_stepFn'
  | 'expectTimeout'
  // Mobilewright's expect reads a state with it; the façade's isEnabled() and the rest read theirs
  | '_resolveState'

export type ScreenNotExposed =
  // Dialogs are interrupts, which the hook handles on every read
  | 'on'
  | 'once'
  | 'off'
  | 'waitForEvent'
  // Cases act on elements, not on coordinates
  | 'tap'
  | 'doubleTap'
  | 'longPress'
  | 'gesture'
  // pressButton('BACK') is the one way back
  | 'goBack'
  // Whether the keyboard shows, and hiding it: a case goes by what the App shows
  // (mobilewright-upgrade)
  | 'keyboard'
  // Raw platform type names, as on Locator
  | 'getByType'
  // WebView locators are not portable (A§6.1)
  | 'getByWebView'
  // Mobilewright's wiring into Playwright's steps
  | 'setStepFn'

export type LocatorCovered = Covered<Uncovered<MwLocator, Locator, LocatorNotExposed>>
export type ScreenCovered = Covered<Uncovered<MwScreen, Screen, ScreenNotExposed>>
export type ViewNodeCovered = Covered<Uncovered<MwViewNode, ViewNode, never>>
