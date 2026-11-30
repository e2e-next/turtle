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
| Messages, Cart (for now) | 4.11 Chat's top bar (title in the middle, Messages with its chat button on the right) | `messages-default`, `cart-default` | No back button on a tab's own page; Messages' chat button (a new message) does nothing yet, and Cart has none. |
| Me (for now) | 7. Profile - Account Owner's top bar: camera, logo, menu | `me-default` | The logo is labelled "Me"; the camera (a new post) does nothing yet. |
| The empty state of a page still to come | 3.4 Password Changed: its picture 108 below the status bar, title and text | every tab screenshot | The tab's icon on the card's tile where the kit has a lock. |
| Me's menu | 7.3 Profile - More | `me-menu` | Only Sign out for now. |
| Feed | 4. Timeline - Post, 4.1 Timeline - Post Scroll, Like, 4.2 Timeline - Post More Caption, 4.4 Timeline - Post Grid 4 and 4. Timeline - Post Full Page: the top bar (white once scrolled), the Live Memories row, the post card, its like, comment and share pills, the caption shut to two lines ending in "more" and opened with the tag in blue, the time under it | `feed-default`, `feed-memories`, `feed-liked`, `feed-caption-open`, `feed-grid`, `feed-grid-4`, `feed-latest`, `feed-refreshing`, `feed-loading`, `feed-loading-more`, `feed-empty`, `feed-error` | The logo is labelled "Feed"; the right button opens Messages, the camera and the first tile (the kit's Your Story, here New post) wait for the composer. Live Memories are the people the user follows, from the Following list's authors, each on the first photo of their newest post; a tile scrolls to that post. Following and Latest are the kit's segmented control from 2.3 OTP Verification, between the row and the posts, the kit's 24 from the row to the first post split 8 above it and 16 under it. Four photos are 4.4's Post Grid, four tiles 3 apart (the seed's `p50`, third in `u01`'s Following, and `p21`); two or three are its tiles too (two side by side, or one tall beside two), only the square's outer corners rounded. A post's item is Pond's row, the chat row's metrics on Greyscale/50 inside the card, with its photo, title, price and a chevron. The caption's tag is the post's topic. Pull to refresh is Material 3's indicator in Pond's colours; the next page's spinner and the empty and error states are the foundation's. |
| Comments | 4.5 Comments, 4.6 Comments - Full | `comments-default`, `comments-full`, `comments-incomplete`, `comments-empty` | The kit's sheet with the post's caption and tag, a line, each comment with its time and Reply, the field with its send arrow and the 😍 button. Pond's comments have no likes or replies, so the hearts and "View 2 replies" are left out, and every comment is in the 13/18 that two of the kit's three use (its first is in Body/small); Reply starts the field with the author's handle, 😍 adds itself to it, and Send with nothing written says so under the field. A post with no comments says so in one line of Body/small and Greyscale/400 where the comments would be. A tall sheet stops 24 under the status bar, as 4.6. |
| Share | 4.7 Share | `share-default`, `share-chosen` | The people are those the user chats with, four to a row with the kit's 29 between avatars from the left, the rest of a wider row left empty; tapping one chooses them (a Primary ring and a tick, Pond's), and Share sends each a message with the post. Search filters them by name. |
| A post's more menu | 7.3 Profile - More | `feed-menu` | Comments, Share and, when the post has one, the item. |
| Item (for now) | 4.11 Chat's top bar: back and the title | `item-stub` | Where a post's item leads until the item page is merged in, under the same route. |
| The tab bar | Bottom Tabs (4. Timeline - Post, 5. Explore, 7. Profile) | every tab screenshot | Pond's five tabs, Discover, Feed, Messages, Cart and Me, with Iconly's Discovery, Home, Chat and Buy and the user's avatar; the cart's count in the kit's Primary badge. |

## Effects not reproduced

- The kit's iOS status bar and home indicator: Android's own status bar and gesture bar instead.
- The kit's drawn number keypad on the sign-in and code frames: Android's keyboard instead.
- Text wraps where the wider screen gives it room (a Pixel 8 is 411 dp wide to the kit's 375).
- The few kit texts set in SF Pro (the text under the Password Changed picture) are in Inter at the kit's size, line height and spacing, their lines balanced so that none ends on a word alone.
- The Timeline's top bar, once scrolled, is white with the kit's 50 background blur left out (Compose has no backdrop blur), and the posts stop under it rather than pass behind it. The kit's faded last comment at the bottom of 4.6 is left out too.
- Six code boxes 52 wide and 16 apart need 392 dp, more than a Pixel 8's 363 between the margins, so their gaps narrow to fit; the boxes keep the kit's size.
