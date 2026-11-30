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

- **Kept from the kit:** Greyscale 50–900 (`#F7F7F8` `#E7E8EA` `#CFD0D5` `#B8B9C0` `#A0A1AB` `#707281` `#585B6C` `#414357` `#20233C` `#11142D`), Text/Secondary `#808191` and Text/Tertiary `#B2B3BD`, and the accents Blue `#3F8CFF` (hashtags), Coral `#FF754C` (a liked post, errors), De York `#7FBA7A` and Goldenrod `#FFCE73` (sparkles); and, as the kit draws its Password Changed picture, its green `#4ADE80` (a sparkle, the stars in the bubble) and its lower-case greyscale/500 `#64748B` for the text under it. Counts are the kit's Primary circle. The scrim behind a sheet or dialog is Greyscale/900 at 30 %.
- **Light only:** Pond shows the kit's light mode even when the system is dark; there is no dark scheme.
- **Logo:** a drop and two ripples around it, concentric rings in Primary/500, 400 and 200 (`android/app/src/main/res/drawable/ic_pond_logo.xml`), set where the kit sets its own: over the name on the splash, beside it on onboarding, alone in the middle of the Timeline's and the Profile's top bars. The outer ripple touches the drawable's edges, so the logo is as big on screen as the kit's App Logo it stands in for (74 on the splash, 24 in a top bar).
- **App icon:** adaptive, the same ripples in white on Primary/500, with a monochrome layer for themed icons (`android/app/src/main/res/mipmap-anydpi/ic_launcher.xml`).
- **Icons:** the kit's own sets, Iconly 2 (Curved, Light where the kit uses Light) and coolicons, as vector drawables; a selected tab's icon is filled in Primary with white details, as the kit draws it. Where they come from is in `SOURCES.md`.
- **Where they live:** `android/…/ui/theme/` (`Color.kt`, `Type.kt`, `Shape.kt`) for Compose and `android/app/src/main/res/values/colors.xml` and `themes.xml` for Views; the two hold the same values.

## Pages

Which kit frame each Pond screen follows, and its screenshots in `screens/` (`<page>-<state>.png`, taken on a Pixel 8 emulator, 1080×2400).

| Pond screen | Kit frame | Screenshots | Pond's own |
|---|---|---|---|
| Splash | 1. Splash Screen | `splash-default` | The kit's mark and sparkles with Pond's logo and name; Android 12's own splash is left blank white so that this one is what shows. |
| Onboarding | 1.1 Onboarding | `onboarding-default`, `onboarding-guidelines` | Pond's photos in the collage and #OurPond; "Continue with phone" where the kit has Login with Google (a phone in the white tile); the second button opens Pond's community guidelines in a dialog. |
| Sign in: phone | 2.4 OTP Verification - Phone Number, with 2. Sign In - Empty State and 2.1 Sign In - Active State for the field and button | `login-empty`, `login-filled` | Phone only, so no Email/Phone switch and no flag; the country code and its line stay. The field has the focus and the keyboard is up as the page opens, as the kit draws it. |
| Sign in: code | 2.5 Verification Code | `login-code`, `login-code-error` | Six boxes for Pond's six digits, closer together than the kit's four when the width asks; the error state (coral boxes and line) is Pond's. Send Code and Verify are the kit's full Primary from the start, as the kit never draws a faded button; tapped before the field is filled, they say under it what is missing. |
| Discover (for now) | 5. Explore: its Greyscale/50 page and search field, no title | `discover-default` | The search does nothing yet. |
| Messages (Android Views) | 4.11 Chat: its top bar, Search row (field and New square), chat rows with the count, the time and the white bubble under an unread chat's avatar, and read rows with neither count nor time, their name 9 under the top and right over the message as the kit has them; the empty, no-match and error states laid out as 3.4 Password Changed: its picture, title and text, and Try again (the kit's Primary button, 52 high, radius 12) at the foot, 24 above the tab bar, the room under the tabs shared as the kit shares its page (108 above the picture to 246 under the text), the button's place kept when there is none | `messages-default`, `messages-unread`, `messages-to-reply`, `messages-search`, `messages-search-empty`, `messages-empty`, `messages-error`, `messages-help` | Help (Iconly Info Square) where the kit has back, as a tab's page has none; New message on the right is disabled, a new chat being a page still to come. Pond's three tabs, All, Unread and To reply (the chats where the other person wrote last), 24 under the search, as the kit's pills under a post (4.1 Timeline: 36 high, radius 10, 4 apart, a 20 icon, Caption/Large) with Pond's count of chats in each; the selected one is the kit's selected pill, filled (Primary here, Coral there) with the filled icon (Iconly Bold, as the kit's Love-Fill) and white text, the others Greyscale/50 with Greyscale/500. The row of tabs puts the chats 48 lower than the kit's. Each row ends in Reply (Iconly Send, 40 square), so the count and the time stand 48 further in than the kit's 16 and a message is cut sooner. The New square focuses the search, to find whom to write to. Times: today's per the device's clock, then Yesterday, the weekday, the date, where the kit writes "15 min", so that the 12- and 24-hour settings show. Help opens the kit-style dialog. |
| Chat (Android Views) | 4.12 Chat - Detail: the Primary page with its faint pattern, Back and Search in white at 70 %, the avatar, the name in the kit's Poppins SemiBold 18/24, Call and Information squares, the white card with the first message 30 under its top, the two kinds of bubble, each time beside its bubble, the avatar at the foot of the other person's run, and the input with Send | `chat-default`, `chat-polled`, `chat-typing`, `chat-info`, `chat-error` | The card spans the width, where the kit's frame catches it sliding in from 40 to the right. The pattern is Pond's ripples in the kit's manner: thin black lines at 3 %, a shade darker than the Primary under them, on about a tenth of the header. Send is Greyscale/400 and disabled while the input is empty or a message is on its way, Primary once there is text. Status bar icons turn white over the Primary header. Call and Search say they are on their way, Information shows the person's handle, both in the kit-style dialog; the keyboard pushes the input up. With no answer in 4 s the card says Pond cannot be reached, in the style of the text under the kit's Password Changed picture, and the chat shows as soon as a later read answers. |
| Cart (for now) | 4.11 Chat's top bar (the title in the middle) | `cart-default` | No back button on a tab's own page, and no button on the right. |
| Me (for now) | 7. Profile - Account Owner's top bar: camera, logo, menu | `me-default` | The logo is labelled "Me"; the camera (a new post) does nothing yet. |
| The empty state of a page still to come | 3.4 Password Changed: its picture 108 below the status bar, title and text | every tab screenshot | The tab's icon on the card's tile where the kit has a lock. |
| Me's menu | 7.3 Profile - More | `me-menu` | Only Sign out for now. |
| Feed (for now) | 4. Timeline - Post: its top bar and Greyscale/50 page | `feed-default` | The logo is labelled "Feed"; the right button opens Messages. |
| The tab bar | Bottom Tabs (4. Timeline - Post, 5. Explore, 7. Profile) | every tab screenshot | Pond's five tabs, Discover, Feed, Messages, Cart and Me, with Iconly's Discovery, Home, Chat and Buy and the user's avatar; the cart's count in the kit's Primary badge. |

## Effects not reproduced

- The kit's iOS status bar and home indicator: Android's own status bar and gesture bar instead.
- The kit's drawn number keypad on the sign-in and code frames: Android's keyboard instead.
- Text wraps where the wider screen gives it room (a Pixel 8 is 411 dp wide to the kit's 375).
- The few kit texts set in SF Pro (the text under the Password Changed picture) are in Inter at the kit's size, line height and spacing, their lines balanced so that none ends on a word alone.
- Six code boxes 52 wide and 16 apart need 392 dp, more than a Pixel 8's 363 between the margins, so their gaps narrow to fit; the boxes keep the kit's size.
- The kit's Chat - Detail frame is caught mid-slide, its card 40 to the right and cut off at the edge (times read "14:"); Pond's card spans the width with the kit's 24 margins inside.
- A time wider than the kit's "14:20" ("10:31 AM") keeps 16 between it and its bubble, so the bubble's room shrinks by that much.
