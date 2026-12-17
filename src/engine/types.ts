// The façade (A§6.1): what cases, matchers and sessions call. Nothing of Mobilewright's appears in
// it, so a case never names an engine type (A§2.2); the method names are Mobilewright's and
// Playwright's. Only what is implemented is declared: Device.logs(), connect() and the rest of App
// come with the tasks that need them.

/** Mobilewright's roles: one name for the widget types iOS and Android each report */
export type Role =
  | 'button'
  | 'textfield'
  | 'text'
  | 'image'
  | 'switch'
  | 'checkbox'
  | 'radio'
  | 'slider'
  | 'progressbar'
  | 'alert'
  | 'combobox'
  | 'list'
  | 'listitem'
  | 'tab'
  | 'link'
  | 'header'

export type Direction = 'up' | 'down' | 'left' | 'right'

export interface ActionOptions {
  /** How long to wait for the element to be visible, enabled and still, in ms */
  timeout?: number
}

/** A place on an element, as shares of its width and height from its top left corner: { x: 0.5,
 *  y: 0.5 } is its center (iter-3) */
export interface Position {
  x: number
  y: number
}

/** An element's swipe (iter-3) */
export interface ElementSwipeOptions extends ActionOptions {
  /** How far, as a share of the element's size the way it goes, from above 0 to 1: the stroke is
   *  centered on the element, so it stays within it. Half the screen from its center by default */
  distance?: number
  /** In ms: the shorter, the more of a fling */
  duration?: number
}

export interface TapOptions extends ActionOptions {
  /** Where on the element to tap, its center by default: what a child covers there takes a tap of
   *  its center, a card's blank space being elsewhere (iter-3) */
  position?: Position
  /** How many taps at the one place, the element found once: 1 by default (iter-3). On iOS 2 at
   *  most, a double tap: more are USAGE (mobilewright-upgrade) */
  times?: number
  /** With times, the ms from one tap to the next, each sent without waiting for the one before:
   *  100 by default, a double tap's. USAGE on iOS, whose double tap has a time of its own */
  interval?: number
}

export interface SwipeOptions {
  /** Points, half the screen by default */
  distance?: number
  /** In ms */
  duration?: number
  /** The center of the screen by default */
  startX?: number
  startY?: number
}

export interface ScrollOptions {
  /** Swipes before giving up, 10 by default */
  maxSwipes?: number
  /** Which way to swipe while the element is not in the tree at all. 'up', the default, scrolls
   *  the content down; once the element is in the tree, the swipes head for it */
  direction?: 'up' | 'down'
}

/** The shape of Mobilewright's, which coverage.ts holds it to */
export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

/** The shape of Mobilewright's, which coverage.ts holds it to */
export interface ViewNode {
  type: string
  label?: string
  identifier?: string
  /** Flutter's Key('…'), debug builds only */
  key?: string
  /** Android's full resource id, `com.example:id/button_a` */
  resourceId?: string
  value?: string
  text?: string
  placeholder?: string
  isVisible: boolean
  isEnabled: boolean
  isSelected?: boolean
  isFocused?: boolean
  isChecked?: boolean
  bounds: Bounds
  children: ViewNode[]
  /** The attributes as the platform reported them */
  raw?: Record<string, unknown>
}

export interface Locator {
  /** A string only. A short Android id matches the full one: 'button_a' finds `com.example:id/button_a` */
  getByTestId(id: string): Locator
  getByRole(role: Role, opts?: { name?: string | RegExp }): Locator
  getByText(text: string | RegExp, opts?: { exact?: boolean }): Locator
  getByLabel(text: string, opts?: { exact?: boolean }): Locator
  getByPlaceholder(text: string, opts?: { exact?: boolean }): Locator
  first(): Locator
  last(): Locator
  nth(index: number): Locator
  filter(opts: { hasText?: string | RegExp; has?: Locator }): Locator
  or(other: Locator): Locator

  // The actions wait for one visible, enabled, still element. More than one visible match on the
  // first read fails at once with AMBIGUOUS_LOCATOR, rather than acting on the first
  tap(opts?: TapOptions): Promise<void>
  longPress(opts?: ActionOptions): Promise<void>
  fill(text: string, opts?: ActionOptions): Promise<void>
  clear(opts?: ActionOptions): Promise<void>
  swipe(direction: Direction, opts?: ElementSwipeOptions): Promise<void>
  scrollIntoView(opts?: ScrollOptions): Promise<void>
  /** Of the element alone. Waits for it to be visible, as an action does */
  screenshot(): Promise<Buffer>

  /** What the locator matches now, visible or not: one read of the tree, and no waiting. The
   *  queries below, and every tier 0 matcher, are built on it */
  nodes(): Promise<ViewNode[]>
  count(): Promise<number>
  // These read one element, now: the visible match, or with none visible the first match; false or
  // null when nothing matches. More than one visible match is AMBIGUOUS_LOCATOR
  isVisible(): Promise<boolean>
  isEnabled(): Promise<boolean>
  isChecked(): Promise<boolean>
  isSelected(): Promise<boolean>
  isFocused(): Promise<boolean>
  /** The text, else the label, else the value, as Mobilewright reads it */
  getText(): Promise<string | null>
  getValue(): Promise<string | null>
  /** One of the attributes the platform reported (ViewNode.raw), as text */
  getAttribute(name: string): Promise<string | null>
  boundingBox(): Promise<Bounds | null>
  /** The locator as code, `getByTestId('row').nth(1)`: for errors, and for the code a session
   *  echoes */
  describe(): string
}

export interface Screen extends Pick<
  Locator,
  'getByTestId' | 'getByRole' | 'getByText' | 'getByLabel' | 'getByPlaceholder'
> {
  /** Interrupts on screen are handled first: this is the tree after them */
  viewTree(): Promise<ViewNode[]>
  /** `path` also saves it there */
  screenshot(opts?: { scale?: number; clip?: Bounds; path?: string }): Promise<Buffer>
  swipe(direction: Direction, opts?: SwipeOptions): Promise<void>
  pressButton(name: 'BACK' | 'HOME' | 'ENTER' | 'VOLUME_UP' | 'VOLUME_DOWN'): Promise<void>
}

export interface DeviceInfo {
  /** mobilecli's id for the device: an Android emulator's AVD name, a real Android device's serial,
   *  an iOS device's UDID. adb knows an emulator by its serial instead, emulator-5554 */
  id: string
  platform: 'ios' | 'android'
}

export interface Device {
  info(): DeviceInfo
  /** Changes device settings in the middle of a case, by the names and values of the md's
   *  settings:, several at once: `{ timeZone: 'Asia/Tokyo' }`. They go back with those of settings:
   *  as the case ends, passed or not. The App is left as it is: where it reads one as it starts, a
   *  launch comes after. On an iOS simulator both timeZone and timeFormat take the App's next
   *  launch, not one with resume; animations iOS has no setting of (settings-mid-case) */
  settings(settings: Record<string, string>): Promise<void>
}

/** The App under test, by the project's bundleId. Snapshots work on Android, where one takes a debug
 *  build, whose data run-as reads, on an iOS simulator, whose App's data is on this Mac
 *  (ios-app-snapshot), and on a real iPhone, of a build signed for development (ios-real-device) */
export interface App {
  /** A cold start: a running App is stopped first. With the project's launchActivity, which a
   *  debug build with two LAUNCHER activities needs. With a snapshot, the App's data is put back
   *  to that snapshot first, its runtime permissions left as they are. With resume, not a cold
   *  start: the App is not stopped, and comes back to the front where it was left (iter-3). On iOS,
   *  turtle launches it with simctl or devicectl. On each, it waits for the App in front */
  launch(opts?: { snapshot?: string; resume?: boolean }): Promise<void>
  terminate(): Promise<void>
  /** Opens the URL on the device, for the App that handles it */
  deeplink(url: string): Promise<void>
  /** Saves the App's data, as it is now, as the snapshot `name` in .turtle/snapshots, iOS's in
   *  .turtle/snapshots/ios: each platform keeps its own, of the same name too. On an iOS simulator
   *  its keychain items as well, which it puts back on that simulator alone; on a real iPhone not,
   *  and it takes 11 s more, for what iOS has yet to write. A snapshot of that name already there is
   *  USAGE, unless `force` */
  snapshot(name: string, opts?: { force?: boolean }): Promise<void>
  /** Permissions by short names, the same on Android and an iOS simulator: location,
   *  location-always, photos, contacts, calendar, microphone, motion; reminders on iOS alone,
   *  camera and notifications on Android alone. On Android, a permission's full name as well,
   *  'android.permission.POST_NOTIFICATIONS'. Grant them before app.launch(): on an iOS simulator,
   *  some grants stop the App where it runs. Not on a real iPhone, which is USAGE */
  grantPermissions(perms: string[]): Promise<void>
}

/**
 * A dialog that can turn up mid-run, and what gets rid of it: a registry per App that every case
 * shares, checked on every read of the tree (Playwright's addLocatorHandler). A Braze in-app
 * message is one entry for all campaigns: its containers, joined with or(), handled with BACK.
 */
export interface Interrupt {
  /** What action.log and observe report */
  name: string
  /** The one platform it turns up on, a system dialog of iOS's say: none for a dialog of the App's
   *  own, which both platforms show */
  platform?: 'android' | 'ios'
  /** Its sign. A visible match anywhere sets it off, so keep it narrow */
  when: (screen: Screen) => Locator
  /** Usually locator.tap(). Reads of the tree in here are not checked for interrupts again */
  handle: (locator: Locator, screen: Screen) => Promise<void>
}
