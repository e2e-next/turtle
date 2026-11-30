# Pond for Android: conventions

What every page of the App keeps to, so that pages written at different times read as one App and turtle finds what it needs.

## Project

- Kotlin, one module `app`, minSdk 29, compile and target SDK 36, JDK 17. Versions pinned in `gradle/libs.versions.toml`; Compose by its BOM. No version ranges, no `+`.
- applicationId `io.github.e2e_next.pond`; the code's package is `io.github.e2e_next.pond`.
- Only a debug build is used: debuggable, `network_security_config` trusting user CAs under debug-overrides, no pinning, every ABI.
- Packages: `data/` (the API client, its models, the session store), `ui/theme/` (`PondTheme`, colours, type, shapes), `ui/components/` (the shared pieces), and one package per page under `ui/` (`ui/login/`, `ui/cart/`, …).

## Look

- The reference is the Memorisely – Social Network – UI Kit (Figma community), followed exactly: its layouts, sizes, spacing, radii, shadows, type, colours, icon style and the way it treats photos. A page the kit has follows that frame (`../design/README.md` says which); a page it lacks is built from the kit's components in the same way. Only the brand is Pond's: the name, the ripple logo, the App icon and the primary colour (Pond's teal scale stands in for the kit's purple, Primary/50…900 and its opacities, one for one).
- The kit's frames, read from the Figma file, are a design pack kept outside the repository (each frame at 2x and its layer tree with positions, fills, radii, shadows and text styles, and the kit's colour and text styles); it is not copied in. `../design/screens/` holds Pond's own screenshots.
- Light only: Pond shows light even when the system is dark. There is no dark colour scheme and no `values-night/`.
- Colours, type and shapes come only from `PondTheme` (Compose) and `colors.xml` / `themes.xml` (Views, `Theme.Material3.Light`). No colour literal outside `ui/theme/` and `res/values*/colors.xml`.
- Inter, bundled in `res/font/`, for every text; Tinos Bold only for Pond's name on the splash and onboarding, as the kit sets its own; Poppins SemiBold where the kit sets Poppins (a chat's name). Chinese, later, in the system font.
- Sizes in dp from the kit's pt one to one; content stretches with the screen's width rather than assuming 375, with the kit's side margins (24).
- Android's own status bar, gesture navigation and back, and Android's keyboard where the kit draws a keypad: no iOS status bar or home indicator. Everything else as the kit draws it.
- Photos are Pond's own, from the server's `/images` (`../server/API.md`), never the kit's; texts are Pond's own, in the kit's tone and lengths.

## Texts

- The first version is in English only: every text on screen is a string resource in `values/`. Chinese, and a language switch in settings, come later.
- Each page keeps its strings in its own file, `res/values/strings_<page>.xml`; shared ones in `strings_common.xml`. Names start with the page: `cart_title`.
- Texts the server sends (posts, names, items) are not resources: the server answers in the language of `x-app-language`, which the App sends as `en`.

## ids

- snake_case, `page_element`: `cart_item_title`, `chat_send`, `login_phone`. Every row of a list has the same id; turtle tells them apart with `nth` and chained locators.
- Compose: `Modifier.testTag("cart_item_title")` with a string literal, never built from parts, so the public check in turtle's tests can read every id from the source. The shared pieces in `ui/components/` take their ids as parameters (`testTag`, `errorTestTag`, `titleTestTag`, …); the call site passes a literal, `PrimaryButton(…, testTag = "login_submit")`, so a check reads both `testTag("…")` and `…TestTag = "…"` / `testTag = "…"`. The few ids a component sets itself are literals inside it: the tab bar's `tab_icon` and `tab_badge` under each `tab_<name>`; a tab has no text on screen, its label is its contentDescription. Every screen's root sets `semantics { testTagsAsResourceId = true }`, and so does the root of each Dialog, Popup and ModalBottomSheet, except where `../TRAITS.md` says it is left out on purpose.
- Views: `android:id="@+id/chat_send"`, the same naming.
- Every control a person taps or types into has an id, except those `../TRAITS.md` lists.

## Network

- One OkHttp client for the API and for Coil; it uses the system proxy (OkHttp's default), and adds `x-app-version`, `x-app-language` and, when signed in, `authorization`.
- Base URL `https://api.pond.test`. Image paths from the API are resolved against it.
- Models with kotlinx.serialization, `snake_case` names as `../server/API.md` has them.
- The session (token and user id) in DataStore, not encrypted, so a snapshot of the App's data works on any emulator of the same image.

## Building on the foundation

- **A tab's page** is one line in `ui/main/Tabs.kt` (`TabContent`, which also passes `select` to switch tabs); the page lives in its own package, `ui/<page>/`, with `strings_<page>.xml`. **A page above the tabs** (an item, a chat, checkout) is a `@Serializable` route and one `composable<…>` line in `ui/PondNavHost.kt`; it covers the tab bar and the system back pops it. A page the kit draws over its Bottom Tabs (another person's Profile, 7.2) puts `TabBarAbove(nav)` (`ui/main/TabBarAbove.kt`) at its bottom: the tab it was opened from stays selected, and a tab goes back to the tabs and shows that one.
- **Look:** `PondTheme.colors` (roles: `background`, `backgroundMuted`, `surface`, `surfaceMuted`, `border`, `divider`, `textPrimary`, `textSecondary`, `textTertiary`, `icon`, `primary`, `primaryText`, `primaryContainer`, `ring`, `error`, `like`, `badge`, `link`, `scrim`, …; the scales are `PondPalette`), `PondTheme.type` (the kit's Inter styles with their line heights and letter spacing: `heading1`–`heading6`, `bodyXLarge`, `bodyLarge*`, `bodyMedium*`, `bodySmall*`, `textLarge`/`textMedium`/`textSmall` for its Body/Large, Medium and Small, `buttonLarge`/`buttonSmall`, `captionLarge`/`captionSmall`, `titleLarge`/`titleMedium`/`titleSmall` for its Tittle styles, `pictureBody` for the text under its pictures, and `wordmark*` in Tinos; every style draws its glyphs at their exact widths, as Figma does), `PondTheme.shapes` (`small` 8, `pill` 10, `control` 12, `image` 16, `card` 20, `sheet` 32, `circle`), `PondShadows` with `Modifier.pondShadow` (the kit's drop shadows) and `PondSpacing` (gutter 24, control height 52, 48 in sheets, top bar 64, tab bar 61). Views use the `@color/pond_*` roles, `TextAppearance.Pond.*` and `ShapeAppearance.Pond.*`.
- **Pieces** (`ui/components/`), each drawn from the kit's frames: `PrimaryButton` (with the kit's leading white tile), `SecondaryButton`, `SmallButton`, `LinkButton`, `PromptLink` ("Already have an account? Sign in"), `PondIconButton` (40 square, radius 12); `PondTextField` (placeholder, error, a leading prefix, `onEnter` for the keyboard's action key and a hardware ENTER), `PondSearchField`, `PondCodeField` (one box per digit over a single field); `PondTopBar` (back, title, actions) and `PondLogoTopBar` (the Timeline's and the Profile's: logo in the middle, a button each side); `PondTabBar` (icons only, the Me tab an avatar); `PondAvatar` (with its ring); `PondBadge` / `PondDot`; `PondCard` (the post card); `PondChip` and `PondCountPill`; `PondListRow` (the chat row) and `PondMenuRow`; `OrDivider`; `EmptyState`, `LoadingState`, `ErrorState` (with retry); `PondDialog`; `PondBottomSheet` (the floating sheet of Comments, Share and Profile More); `PondLogo`, `PondWordmark`, `PondSplashMark`, `Sparkle`. Use them before writing a new one; a new shared piece goes there too.
- **Icons** are the kit's icon sets as vector drawables in `res/drawable/ic_<name>.xml`: Iconly 2 (Curved, and Light where the kit uses Light), the set the kit's own are named after, and coolicons for the few it draws from coolicons or lacks. `ic_<name>_filled.xml` is the selected tab's: the shape filled in Primary, its details in white, drawn as it is (no tint). Sources and licences are in `../design/SOURCES.md` (written by `../server/images/fetch.ts`); add an icon from the same sets the same way.
- **Data:** `appContainer()` in Compose (`context.container` elsewhere) gives `api` (`PondApi`, every endpoint of `../server/API.md`), `store` (`SessionStore`) and `cartCount` (the cart tab's badge: set it from `Cart.count` whenever a call answers with the cart). Calls throw `ApiException` (`status`, `code` as API.md names it, `message` already in the App's language) or `NetworkException`; a 401 on a signed-in call clears the session and the App goes back to sign in. Image paths go through `api.imageUrl(path)`. A page's state is a `ViewModel` made with `viewModel { … }` from the container.
- **Versions:** the newest Compose (1.12+), core, lifecycle, navigation, OkHttp and Coil releases need compileSdk 37; `gradle/libs.versions.toml` pins the last ones that build against 36. Moving to 37 is one change for all of them, with the SDK platform 37 installed.
