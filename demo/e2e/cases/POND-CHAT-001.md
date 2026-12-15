---
id: POND-CHAT-001
title: A message sent in a chat shows in it, and Send waits for the next one
tags: [messages, chat, p0]
devices: [android-emu, ios-sim]
---
## Preconditions
- Signed in as u01 (the snapshot u01), who has a chat with Owen Kessler

## Steps
1. Start Pond
   Expect: "Discover" is selected in the bottom bar
2. Tap "Messages" in the bottom bar
   Expect: the title is "Messages"
3. Tap the chat with "Owen Kessler"
   Expect: the chat's name is "Owen Kessler", the input is empty and "Send" is disabled
4. Type "Saturday at ten works for me" in the input
   Expect: "Send" is enabled
5. Tap "Send"
   Expect: the last message in the chat is "Saturday at ten works for me", the input is empty and "Send" is disabled

## Network expectations
- POST /conversations/c01/messages is sent with text equal to "Saturday at ten works for me" in the body
