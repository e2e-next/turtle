# Design

Pond follows the Memorisely – Social Network – UI Kit on the Figma community exactly, in light mode: the same layouts, sizes, spacing, radii, shadows, type, colours, icon style and treatment of photos, with Pond's own brand. The kit's frames, read from the Figma file (each at 2x with its layer tree), are a design pack kept outside this repository. Pages the kit lacks are built from its components in the same style; their screenshots in `screens/` are the reference for later changes.

## Brand

What Pond changes in the kit; everything else (greyscale, accents, text greys, type, spacing, radii, shadows) is the kit's.

- **Name:** Pond, 池塘 in Chinese (`app_name`). Set in Tinos Bold where the kit sets its name in Tinos (the splash, 36/41.4; onboarding, 18/24; the #OurPond tag, 11), in Heading 2 where the kit uses Inter.
- **Primary colour:** pond-water teal `#12827C` in place of the kit's purple `#6C5DD3`, one step for one step: every Primary/50…900 the kit uses, its opacities (5, 10, 50, 75 %) and Primary/Shades. It is a green-blue like still water in shade, and dark enough for white bold text on a button (4.7:1, the kit's purple is 5.1:1). The 50–900 scale is made from it with the kit's own steps: 50–400 mix it with white by the share the kit's purple tints use (90, 80, 60, 40, 20 %), 600–900 darken it by the kit's shade ratios (×0.86, 0.77, 0.70, 0.60).

  | Step | 50 | 100 | 200 | 300 | 400 | **500** | 600 | 700 | 800 | 900 | Shades |
  |---|---|---|---|---|---|---|---|---|---|---|---|
  | Pond | `#E8F3F2` | `#D0E6E5` | `#9FCDCA` | `#72B4B1` | `#419B96` | **`#12827C`** | `#0F6F6A` | `#0E645F` | `#0D5B57` | `#0B4E4B` | `#B5E6E3` |
  | kit | `#F0EFFB` | `#E2DFF6` | `#C4BEED` | `#A79EE5` | `#897DDC` | `#6C5DD3` | `#5B4EBC` | `#5347A3` | `#4C4194` | `#41387F` | `#CFC8FF` |

- **Kept from the kit:** Greyscale 50–900 (`#F7F7F8` `#E7E8EA` `#CFD0D5` `#B8B9C0` `#A0A1AB` `#707281` `#585B6C` `#414357` `#20233C` `#11142D`), Text/Secondary `#808191` and Text/Tertiary `#B2B3BD`, and the accents Blue `#3F8CFF` (hashtags), Coral `#FF754C` (a liked post, errors), De York `#7FBA7A` and Goldenrod `#FFCE73` (sparkles). Counts are the kit's Primary circle. The scrim behind a sheet or dialog is Greyscale/900 at 30 %.
- **Light only:** Pond shows the kit's light mode even when the system is dark; there is no dark scheme.
- **Logo:** a drop and two ripples around it, concentric rings in Primary/500, 400 and 200 (`android/app/src/main/res/drawable/ic_pond_logo.xml`), set where the kit sets its own: over the name on the splash, beside it on onboarding and sign in, alone in the middle of the Timeline's top bar.
- **App icon:** adaptive, the same ripples in white on Primary/500, with a monochrome layer for themed icons (`android/app/src/main/res/mipmap-anydpi/ic_launcher.xml`).
- **Icons:** the kit's own sets, Iconly 2 (Curved, Light where the kit uses Light) and coolicons, as vector drawables; a selected tab's icon is filled in Primary with white details, as the kit draws it. Where they come from is in `SOURCES.md`.
- **Where they live:** `android/…/ui/theme/` (`Color.kt`, `Type.kt`, `Shape.kt`) for Compose and `android/app/src/main/res/values/colors.xml` and `themes.xml` for Views; the two hold the same values.

## Pages

Which kit frame each Pond screen follows, and its screenshots in `screens/` (`<page>-<state>.png`, taken on a Pixel 8 emulator, 1080×2400).

| Pond screen | Kit frame | Screenshots | Pond's own |
|---|---|---|---|
| Splash | 1. Splash Screen | `splash-default` | The kit's mark and sparkles with Pond's logo and name; Android 12's own splash is left blank white so that this one is what shows. |
| Onboarding | 1.1 Onboarding | `onboarding-default`, `onboarding-guidelines` | Pond's photos in the collage and #OurPond; "Continue with phone" where the kit has Login with Google (a phone in the white tile); the second button opens Pond's community guidelines in a dialog. |
| Sign in: phone | 2.4 OTP Verification - Phone Number, with 2. Sign In - Empty State and 2.1 Sign In - Active State for the field and button | `login-empty`, `login-filled` | Phone only, so no Email/Phone switch and no flag; the country code and its line stay. |
| Sign in: code | 2.5 Verification Code | `login-code`, `login-code-error` | Six boxes for Pond's six digits, closer together than the kit's four when the width asks; the error state (coral boxes and line) is Pond's. |
| Discover, Messages, Cart, Me (for now) | 4.11 Chat's top bar (title in the middle); 3.4 Password Changed for the empty state | `discover-default`, `messages-default`, `cart-default`, `me-default` | No back button on a tab's own page; the empty state's picture is the kit's circle and sparkles with the tab's icon. |
| Me's menu | 7.3 Profile - More | `me-menu` | Only Sign out for now. |
| Feed (for now) | 4. Timeline - Post: its top bar and Greyscale/50 page | `feed-default` | The logo is labelled "Feed"; the right button opens Messages. |
| The tab bar | Bottom Tabs (4. Timeline - Post, 5. Explore, 7. Profile) | every tab screenshot | Pond's five tabs, Discover, Feed, Messages, Cart and Me, with Iconly's Discovery, Home, Chat and Buy and the user's avatar; the cart's count in the kit's Primary badge. |

## Effects not reproduced

- The kit's iOS status bar and home indicator: Android's own status bar and gesture bar instead.
- The kit's drawn number keypad on the sign-in and code frames: Android's keyboard instead.
- Text wraps where the wider screen gives it room (a Pixel 8 is 411 dp wide to the kit's 375).
