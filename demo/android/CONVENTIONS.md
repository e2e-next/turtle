# Pond for Android: conventions

What every page of the App keeps to, so that pages written at different times read as one App and turtle finds what it needs.

## Project

- Kotlin, one module `app`, minSdk 29, compile and target SDK 36, JDK 17. Versions pinned in `gradle/libs.versions.toml`; Compose by its BOM. No version ranges, no `+`.
- applicationId `io.github.e2e_next.pond`; the code's package is `io.github.e2e_next.pond`.
- Only a debug build is used: debuggable, `network_security_config` trusting user CAs under debug-overrides, no pinning, every ABI.
- Packages: `data/` (the API client, its models, the session store), `ui/theme/` (`PondTheme`, colours, type, shapes), `ui/components/` (the shared pieces), and one package per page under `ui/` (`ui/login/`, `ui/cart/`, …).

## Look

- Every screen follows the Memorisely – Social Network – UI Kit (Figma community) where it has the page, and its components where it does not: the same type scale, spacing, corner radii, cards and list rows. The brand is Pond's: name, logo, App icon and primary colour.
- Colours, type and shapes come only from `PondTheme` (Compose) and `colors.xml` / `themes.xml` (Views, `Theme.Material3.DayNight`). No colour literal outside `ui/theme/` and `res/values*/colors.xml`.
- Light and dark both, following the system.
- English text in Inter (bundled in `res/font/`), Chinese in the system font. Icons from Material Symbols Rounded.
- Sizes in dp from the kit's pt one to one; layouts stretch with the screen's width rather than assuming 375.
- Android's own status bar, gesture navigation and back. Dialogs, bottom sheets, switches and snackbars are Material 3's, in Pond's colours and shapes.

## Texts

- The first version is in English only: every text on screen is a string resource in `values/`. Chinese, and a language switch in settings, come later.
- Each page keeps its strings in its own file, `res/values/strings_<page>.xml`; shared ones in `strings_common.xml`. Names start with the page: `cart_title`.
- Texts the server sends (posts, names, items) are not resources: the server answers in the language of `x-app-language`, which the App sends as `en`.

## ids

- snake_case, `page_element`: `cart_item_title`, `chat_send`, `login_phone`. Every row of a list has the same id; turtle tells them apart with `nth` and chained locators.
- Compose: `Modifier.testTag("cart_item_title")` with a string literal, never built from parts, so the public check in turtle's tests can read every id from the source. The shared pieces in `ui/components/` take their ids as parameters (`testTag`, `errorTestTag`, `titleTestTag`, …); the call site passes a literal, `PrimaryButton(…, testTag = "login_submit")`, so a check reads both `testTag("…")` and `…TestTag = "…"` / `testTag = "…"`. The few ids a component sets itself are literals inside it: the tab bar's `tab_icon`, `tab_label` and `tab_badge` under each `tab_<name>`. Every screen's root sets `semantics { testTagsAsResourceId = true }`, and so does the root of each Dialog, Popup and ModalBottomSheet, except where `../TRAITS.md` says it is left out on purpose.
- Views: `android:id="@+id/chat_send"`, the same naming.
- Every control a person taps or types into has an id, except those `../TRAITS.md` lists.

## Network

- One OkHttp client for the API and for Coil; it uses the system proxy (OkHttp's default), and adds `x-app-version`, `x-app-language` and, when signed in, `authorization`.
- Base URL `https://api.pond.test`. Image paths from the API are resolved against it.
- Models with kotlinx.serialization, `snake_case` names as `../server/API.md` has them.
- The session (token and user id) in DataStore, not encrypted, so a snapshot of the App's data works on any emulator of the same image.

## Building on the foundation

- **A tab's page** is one line in `ui/main/Tabs.kt` (`TabContent`); the page lives in its own package, `ui/<page>/`, with `strings_<page>.xml`. **A page above the tabs** (an item, a chat, checkout) is a `@Serializable` route and one `composable<…>` line in `ui/PondNavHost.kt`; it covers the tab bar and the system back pops it.
- **Look:** `PondTheme.colors` (roles: `background`, `surface`, `surfaceMuted`, `textPrimary`, `textSecondary`, `textTertiary`, `primary`, `primaryText`, `border`, `divider`, `error`, `badge`, …), `PondTheme.type` (the kit's `heading1`–`heading6`, `bodyXLarge`, `bodyLarge*`, `bodyMedium*`, `bodySmall*`), `PondTheme.shapes` (`control` 14, `card` 20, `sheet`/`dialog` 24, `pill`) and `PondSpacing` (gutter 24, control height 52). Views use the `@color/pond_*` roles, `TextAppearance.Pond.*` and `ShapeAppearance.Pond.*`; `values-night/colors.xml` switches the roles, never a layout.
- **Pieces** (`ui/components/`): `PrimaryButton`, `SecondaryButton`, `LinkButton`, `PondIconButton`, `PondTextField` (placeholder, error, `onEnter` for the keyboard's action key and a hardware ENTER), `PondTopBar` / `PondLargeTopBar`, `PondTabBar`, `PondAvatar`, `PondBadge` / `PondDot`, `PondCard`, `PondListRow`, `PondChip`, `EmptyState`, `LoadingState`, `ErrorState` (with retry), `PondDialog`, `PondBottomSheet`, `PondWordmark`. Use them before writing a new one; a new shared piece goes there too.
- **Icons** are Material Symbols Rounded vector drawables in `res/drawable/ic_<name>.xml` (`ic_<name>_filled.xml` for the filled one), taken from google/material-design-icons `symbols/android/<name>/materialsymbolsrounded/`. Add the ones a page needs the same way.
- **Data:** `appContainer()` in Compose (`context.container` elsewhere) gives `api` (`PondApi`, every endpoint of `../server/API.md`), `store` (`SessionStore`) and `cartCount` (the cart tab's badge: set it from `Cart.count` whenever a call answers with the cart). Calls throw `ApiException` (`status`, `code` as API.md names it, `message` already in the App's language) or `NetworkException`; a 401 on a signed-in call clears the session and the App goes back to sign in. Image paths go through `api.imageUrl(path)`. A page's state is a `ViewModel` made with `viewModel { … }` from the container.
- **Versions:** the newest Compose (1.12+), core, lifecycle, navigation, OkHttp and Coil releases need compileSdk 37; `gradle/libs.versions.toml` pins the last ones that build against 36. Moving to 37 is one change for all of them, with the SDK platform 37 installed.
