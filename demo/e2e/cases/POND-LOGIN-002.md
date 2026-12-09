---
id: POND-LOGIN-002
title: A sign-in code the server cannot send says why
tags: [login, network, p1]
devices: [android-emu, ios-sim]
network: scenarios/code-fails.scenario.json
---
## Preconditions
- Pond as just installed, at onboarding (the snapshot fresh)
- The server answers every request for a sign-in code with 500 (the scenario)

## Steps
1. Start Pond
   Expect: "Continue with phone" is shown
2. Tap "Sign in"
   Expect: the title is "Sign in with phone"
3. Type "555-0101" in "Phone number"
4. Tap "Send Code"
   Expect: "Pond had a problem on its side." is shown, and the title is still "Sign in with phone"

## Network expectations
- POST /auth/code is sent with phone equal to "5550101" in the body
