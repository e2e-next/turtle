# Design

Pond is built from the Memorisely – Social Network – UI Kit on the Figma community, with Pond's own brand. Pages the kit lacks are written in code in the same style; their screenshots in `screens/` are the reference for later changes.

## Brand

What Pond changes in the kit; everything else (greyscale, accents, type, spacing, radii) is the kit's.

- **Name:** Pond, 池塘 in Chinese (`app_name`).
- **Primary colour:** pond-water teal `#12827C` in place of the kit's purple `#6C5DD3`. It is a green-blue like still water in shade, and dark enough for white bold text on a button (4.7:1, the kit's purple is 5.1:1). The 50–900 scale is made from it with the kit's own steps: 50–400 mix it with white by the share the kit's purple tints use (90, 80, 60, 40, 20 %), 600–900 darken it by the kit's shade ratios (×0.86, 0.77, 0.70, 0.60).

  | Step | 50 | 100 | 200 | 300 | 400 | **500** | 600 | 700 | 800 | 900 |
  |---|---|---|---|---|---|---|---|---|---|---|
  | Pond | `#E8F3F2` | `#D0E6E5` | `#9FCDCA` | `#72B4B1` | `#419B96` | **`#12827C`** | `#0F6F6A` | `#0E645F` | `#0D5B57` | `#0B4E4B` |
  | kit | `#F0EFFB` | `#E2DFF6` | `#C4BEED` | `#A79EE5` | `#897DDC` | `#6C5DD3` | `#5B4EBC` | `#5347A3` | `#4C4194` | `#41387F` |

- **Kept from the kit:** Greyscale 50–900 (`#F7F7F8` … `#11142D`) and the accents Dodger blue `#3F8CFF`, Goldenrod `#FFCE73`, De York `#7FBA7A`, Coral `#FF754C`. None clashes with the teal; Coral is Pond's error and badge colour, as the kit has no red.
- **Dark mode:** background Greyscale/900, cards and fields Greyscale/800, borders Greyscale/700, text white and Greyscale/300; buttons stay Primary/500, links and other primary text use Primary/300 to read on the dark background.
- **Logo:** a drop and two ripples around it, concentric rings in Primary/500, 400 and 200 (`android/app/src/main/res/drawable/ic_pond_logo.xml`), set beside the name where the kit sets its own.
- **App icon:** adaptive, the same ripples in white on Primary/500, with a monochrome layer for themed icons (`android/app/src/main/res/mipmap-anydpi/ic_launcher.xml`).
- **Where they live:** `android/…/ui/theme/Color.kt` for Compose and `android/app/src/main/res/values/colors.xml` (roles redefined in `values-night/`) for Views; the two hold the same values.

## Pages

## Effects not reproduced
