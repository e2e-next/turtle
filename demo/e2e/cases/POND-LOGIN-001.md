---
id: POND-LOGIN-001
title: The system's back on sign in goes back to onboarding
tags: [login, p1]
devices: [android-emu, ios-sim]
---
## Preconditions
- Pond as just installed, at onboarding (the snapshot fresh)

## Steps
1. Start Pond
   Expect: "Continue with phone" is shown
2. Tap "Sign in"
   Expect: the title is "Sign in with phone"
3. Go back with the system's back: Android's back, iOS's swipe in from the left edge
   Expect: onboarding is shown again, with "Continue with phone"
