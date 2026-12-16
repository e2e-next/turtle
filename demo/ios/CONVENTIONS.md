# Pond for iOS: conventions

What every page of the iOS App keeps to, so that it is the Android App's twin: the same pages, texts, ids and requests, as `../android/CONVENTIONS.md` and `../TRAITS.md` have them. Read those first; this file says only how each thing is done on iOS.

## Project

- Xcode 26.2, iOS 17.0 and up, iPhone only, portrait, light only. No third-party code, no SPM packages. Swift 5 language mode.
- `Pond.xcodeproj` has one target, Pond, whose sources are the folder `Pond/` as a synchronized group: a file added under `Pond/` is in the target without touching the project file. The shared scheme `Pond` builds it.
- Settings live in `Pond.xcconfig` (committed), which ends with `#include? "Local.xcconfig"` (git-ignored: `DEVELOPMENT_TEAM` and `BUNDLE_PREFIX`, see `Local.xcconfig.example`). The bundle id is `$(BUNDLE_PREFIX).pond`, `io.github.e2e-next` by default. No team id is ever committed.
- `Info.plist` sits beside the project, outside `Pond/`, and is merged with the generated one: fonts (`UIAppFonts`), `UILaunchScreen` (blank white), `UIUserInterfaceStyle` Light.
- Folders, after Android's packages:
  - `Pond/App/`: the App, its container, the root and navigation;
  - `Pond/Data/`: the API client, its models, the session store;
  - `Pond/UI/Theme/`: colours, type, shapes, shadows, spacing, with Android's `ui/theme/` values;
  - `Pond/UI/Components/`: one file per Android `ui/components/` file, the same names (`Buttons.swift` holds `PrimaryButton`, `SecondaryButton`, …);
  - `Pond/UI/<Page>/`: one folder per page (`Login/`, `Onboarding/`, `Main/`, …);
  - `Pond/Resources/`: `Fonts/`, `Assets.xcassets`, `en.lproj/`.
- Generated files are committed and never edited by hand: `en.lproj/*.strings` and `*.stringsdict` (`scripts/strings.ts`), the icon imagesets (`scripts/icons.ts`), the App icon (`scripts/app-icon.ts`). Each script has `--check`, which fails when its output is out of date.

## Translating a page

- Translate Android's Kotlin file by file, not its screenshots: sizes, spacing, texts, requests and state changes are all in the Kotlin. Android dp = iOS pt.
- Keep Android's names: a Composable `PondTopBar(title:, onBack:, backTestTag:)` is a SwiftUI view `PondTopBar(title:, onBack:, backTestTag:)`; a `ViewModel` is an `@Observable @MainActor final class` with the same state and methods.
- Keep Android's doc comments, shortened where they speak of Compose.
- The one look difference: iOS keeps the status bar and home indicator (the kit is drawn for iOS). Where Android pads for its system bars, iOS uses the safe area.

## Look

- Colours only from `PondPalette` (the scales) and `PondColors` (the roles, Android's names: `PondColors.textPrimary`, `.primary`, `.scrim`, …). No colour literal outside `UI/Theme/`.
- Type: `PondType.heading2`, `.bodyMedium`, … (every style of Android's `PondTypography`, same names), applied with `.pondText(PondType.bodyMedium)`, which sets the font, the letter spacing and the line height the way Figma draws it (the extra height split above and below each line). Inter for everything; Tinos Bold only for Pond's name; Poppins SemiBold where Android uses it.
- Corner radii from `PondShapes` (`small` 8, `pill` 10, `control` 12, `image` 16, `card` 20, `sheet` 32); shadows with `.pondShadow(PondShadows.sheet)`; spacing from `PondSpacing` (`gutter` 24, `controlHeight` 52, `topBarHeight` 64, `tabBarHeight` 61, …).
- Icons: `Image(decorative: "ic_call")` from the asset catalog (see ids), rendered as a template and tinted, as Android tints them; `ic_*_filled`, `ic_pond_logo` and the launcher's are drawn as they are.
- Photos: `RemoteImage(path:)`, from the server's `/images` through the App's one `URLSession`, cropped to fill, `PondColors.imagePlaceholder` until loaded.

## Texts

- Every text on screen comes from `en.lproj/<table>.strings`, generated from Android's `values/strings_<table>.xml` with the same keys: `tr("login", "login_phone_title")`, with format arguments `tr("item", "item_photo_count", 1, 3)`, plurals `trPlural("feed", "feed_time_days", n)`. Android's `%1$s` is `%1$@` and `%d` is `%ld` in the generated files.
- Texts only iOS has (the camera's purpose, `NSCameraUsageDescription`) are in `Info.plist`, written by hand.
- Texts the server sends are not resources; the App asks for English with `x-app-language: en`.

## ids

- An Android id is an `accessibilityIdentifier` with exactly the same name: `testTag("login_phone")` and `android:id="@+id/messages_row"` become `.accessibilityIdentifier("login_phone")` and `messages_row`. iOS has no package prefix: the id is the name alone.
- Always a string literal at the place it is set or passed, never built from parts. Shared components take their ids as parameters with Android's names (`testTag:`, `errorTestTag:`, `titleTestTag:`, …), and the call site passes a literal: `PrimaryButton(…, testTag: "login_submit")`. `scripts/check-ids.ts` reads `accessibilityIdentifier("…")` and `testTag: "…"` / `…TestTag: "…"` from the Swift, and every id from the Kotlin and the layouts, and lists the differences by page.
- The accessibility tree: a control (a button, a field) is one element, its id on it. A group whose children have ids of their own (a tab with `tab_icon` and `tab_badge`, a row with `cart_item_title`) is a container: `.accessibilityElement(children: .contain)` then its id, so the chain `tab_cart` > `tab_badge` holds; give it `.isButton` and the action when it is tapped as a whole. An icon-only button has Android's contentDescription as its `accessibilityLabel`. Decoration with no text is `.accessibilityHidden(true)`; text cannot be hidden (below).
- What Android leaves without an id on purpose (TRAITS) has none on iOS either.
- A toggle (Android's `toggleable`, a checkbox's or a switch's role) is `.isToggle`, with `.isSelected` when on, and never sets `accessibilityValue`: the tree then reads it as a Switch whose value is `1` or `0`, which is turtle's `checked`; a value of its own (a count) takes that place. A count shown in it stays a text inside it, as Android's merged text is.
- Android's real `Switch` and `SeekBar` (TRAITS) are the system's `Toggle` and `Slider`. A `Toggle` labelled with `.labelsHidden()` is in the tree as a Switch with that label, its value `1` or `0`, holding the UISwitch as a second Switch with no label. A `Slider`'s value in the tree is a percentage: `.accessibilityValue` gives Android's number (Market's price slider reads the yuan).
- An icon from the asset catalog is always `Image(decorative: "ic_…")`. A plain `Image("ic_…")` is in the tree labelled with the asset's name; a container's `children: .ignore` does not take it out, nor, on most pages, does `.accessibilityHidden(true)` (below). Where Android's icon has a contentDescription, that is the label of the element that holds it (the button), or of the image itself; where it has an id (`tab_icon`), the id goes on the image, with no child under it.
- A view with text that must stay out of the tree (a card drawn behind the top one) cannot be hidden on most pages: `.accessibilityHidden(true)` and `.opacity(0)` leave its texts in mobilecli's tree, except in a `ScrollView`, where they take them out unless they are in a `LazyVStack` or a `.contain` container inside it, and `.accessibilityElement(children: .ignore)` leaves them everywhere. UIKit's `accessibilityElementsHidden` takes out a `UILabel`, but not a SwiftUI `Text` hosted in the view. Give it no ids and draw its texts in a `Canvas`, as Discover's deck does.
- A photo with an id and no label (Android's testTag on an image with no contentDescription, `cart_item_photo`) is `RemoteImage` then `.accessibilityElement(children: .ignore)`, `.accessibilityAddTraits(.isImage)`, `.accessibilityHidden(false)` and its id, as `PondAvatar` does with a `testTag`: `RemoteImage` alone is decoration, out of the tree.

## Windows of their own

Android's Dialogs, Popups and bottom sheets are windows of their own, so while one is up the tree holds it alone. On iOS:
- a dialog (`PondDialog`) is a `fullScreenCover` with a clear background, its scrim drawn by itself, shown without the slide;
- a bottom sheet (`PondBottomSheet`) is a `.sheet` with a clear background and Pond's floating card inside, its detent its content's height;
- a bubble or a menu over the page is an overlay marked `.isModal`.
One sheet is up at a time: where Android closes one sheet and opens another at once (a menu's choice), iOS closes the first and opens the next from `pondBottomSheet(isPresented:onDismiss:)`'s `onDismiss`.
What each shows in the tree on the iPhone is written in `../TRAITS.md`'s "On iOS".

## Navigation and back

- `App/RootView.swift` shows the splash (at least 800 ms), then onboarding, sign in or the tabs, as Android's `PondNavHost`; a page above the tabs is a `Route` pushed on the tabs' `NavigationStack`.
- The system navigation bar is hidden; each page draws the kit's top bar. The edge swipe back stays on. There is no system back key: Android's back is the top bar's back button and the edge swipe.
- The keyboard covers the tab bar, as on Android: `MainScreen` ignores the keyboard's safe area.
- Each bottom tab keeps its state while another tab is shown, as Android's do (`rememberSaveableStateHolder` in `ui/main/MainScreen.kt`, with ViewModels that outlive the switch). A tab's page goes when another tab is selected, so its view model is not the page's: it is a property of `TabModels` (`UI/Main/Tabs.swift`), which MainScreen makes once per signed-in session and passes down through `TabContent`. The view model reads nothing until its page first shows (a `start()` from the page's `onAppear`), as Android's is made then. A list keeps its scroll place across a switch of bottom tabs in the view model, the id of its top row through `scrollPosition(id:)` on a `scrollTargetLayout()`. `scrollPosition(id:)` keeps the id but does not always scroll back to it (not when that row can be seen from the top of the list), so when the page appears again a `ScrollViewReader` scrolls to the kept id with `scrollTo(id, anchor: .top)`, as Me and Discover's People do; the row comes back at the top, not at its exact offset. Lists switched within a page (Feed's Following and Latest) keep their exact offsets: each is its own scroll view, all of them always there, the ones not selected 0 high, which takes them out of the tree while each UIScrollView keeps its offset (opacity and `accessibilityHidden` leave a scroll view in the tree). To bring a row to the top, use `ScrollViewReader`'s `scrollTo(_:anchor: .top)`: a `scrollPosition` set to it stops short among lazy rows not yet measured. What only lasts while the page is up (which sheet is open) stays in the page's `@State`.
- What a page above the tabs hands back to a tab's page as it goes (Android's `previousBackStackEntry?.savedStateHandle`, checkout's line short of stock for the cart) is a static of the receiving page's folder (`CartShortLine.pending`), set just before `navigator.pop()` and taken, then cleared, in the tab page's `onAppear`. A pop chosen in a dialog waits for `pondDialog`'s `onDismiss`.
- A field Android gives an action key (Next, Done) that TRAITS names keeps it: `.submitLabel` with `onSubmit`, and for digits `.numbersAndPunctuation`, as the number pad has no return key (Checkout's Postcode). A form's fields share one `@FocusState` of an enum of them, as `UI/Checkout/AddressForm.swift`'s.

## UIKit pages

Android's pages in Views (Messages and Chat, TRAITS) are UIKit on iOS, as `UI/Messages/` and `UI/Chat/` are:
- The page is a `UIViewController` whose views are made in code, a list a `UITableView`. A SwiftUI screen holds it through a private `UIViewControllerRepresentable` that passes the view model's state (read in `body`, so SwiftUI watches it) to the page's `render(_:)` in `updateUIViewController`, with the page's callbacks; dialogs, navigation, `scenePhase` and `onClockChange` stay in the SwiftUI screen. A tab's page sits in `TabContent` with its view model in `TabModels`, and keeps its scroll offset there; a page above the tabs is a `Route` like any other, its screen `.ignoresSafeArea()` with the page using `safeAreaLayoutGuide` and `keyboardLayoutGuide`.
- Ids are `view.accessibilityIdentifier = "messages_row"`, a literal. A `UILabel` is a StaticText; a `UIControl` made a button is `isAccessibilityElement = true` with its label and `accessibilityTraits` (add `.notEnabled` when disabled: `messages_new`); a container with ids under it is a plain view with its own id, `isAccessibilityElement = false`, and is in the tree as Other with its children (`messages_tab_unread` > `messages_tab_badge`), its `.selected` trait read as selected. A cell is a Cell with its children when `isAccessibilityElement = false`.
- Every `UIImageView` is in the tree, even inside a button or with `isAccessibilityElement = false`, as an Image whose identifier is the asset's name (`ic_send`). Draw icons with `IconView` (`UI/Messages/MessagesStyles.swift`), which draws into its layer; a `UIImageView` only where Android's ImageView has an id (an avatar).
- A view at alpha 0 is not in the tree, nor anything in it (`messages_empty` while there are chats), where Android keeps it there, not visible to the user.
- A cell's frame in the tree is the table's whole row, whatever the cell's own frame: a list padded at its sides, as a RecyclerView with padding, is a table inset by that much, its `clipsToBounds` off and a parent clipping it.
- Text in UIKit is `StyledLabel(PondType.…, color:)` with `styledText`, or `PondTextStyle.attributes(color:)` for a field or a button, which set the style's font, spacing and line height as `pondText` does.

## Network

- One `URLSession` (`Data/Http.swift`) for the API and the images, with the default configuration, so it goes through the system's proxy: on the iPhone, Wi-Fi's proxy points `*.pond.test` at the Mac's tunnel.
- On a simulator, which uses the Mac's network, the user default `TurtleProxy`, `host:port`, sends every request of the session through that proxy. turtle passes it at each launch as a launch argument, `-TurtleProxy 127.0.0.1:<port>`, and Pond keeps it in its own defaults for a launch without it (`docs/app-test-build.md` of turtle); by hand, `xcrun simctl launch booted <bundle id> -TurtleProxy 127.0.0.1:8990`. Trust the tunnel's CA with `npx turtle device prepare --project ios-sim`, or `xcrun simctl keychain booted add-root-cert ~/.config/tunnel/ca.pem`.
- Headers as Android's `PondHeaders`: `x-app-version` (the bundle's short version), `x-app-language: en`, and `authorization: Bearer …` to `api.pond.test` only, when signed in.
- Base URL `https://api.pond.test`; image paths resolve against it. Models are `Codable` with snake_case keys, as `../server/API.md` has them. Errors are `ApiError` (`status`, `code`, `message`, `itemId`) and `NetworkError`; a 401 on a signed-in call clears the session and the App goes back to sign in.
- The session (token, user id) and the App's flags (`onboarding_seen`, …) in `UserDefaults`, not encrypted, with Android's key names.
