---
id: POND-TABS-001
title: Signed in, the five tabs each open their page
tags: [tabs, p0]
devices: [android-emu, ios-sim]
---
## Preconditions
- Signed in as u01 (the snapshot u01)

## Steps
1. Start Pond
   Expect: "Discover" is selected in the bottom bar and its search field is shown
2. Tap "Feed" in the bottom bar
   Expect: the logo in the top bar is labelled "Feed" and "Feed" is selected
3. Tap "Messages" in the bottom bar
   Expect: the title is "Messages" and "Messages" is selected
4. Tap "Cart" in the bottom bar
   Expect: the title is "Cart", "Cart" is selected, and its badge shows "3"
5. Tap "Me" in the bottom bar
   Expect: the logo in the top bar is labelled "Me" and "Me" is selected
