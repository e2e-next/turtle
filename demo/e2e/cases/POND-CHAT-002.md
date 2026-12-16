---
id: POND-CHAT-002
title: A message's time follows the device's time zone once Pond is started again
tags: [messages, chat, p1]
devices: [android-emu, ios-sim]
settings:
  timeFormat: 24h
  timeZone: Asia/Tokyo
---
## Preconditions
- Signed in as u01 (the snapshot u01), who has a chat with Owen Kessler

## Steps
1. Start Pond
   Expect: "Discover" is selected in the bottom bar
2. Tap "Messages" in the bottom bar
   Expect: the title is "Messages"
3. Tap the chat with "Owen Kessler"
   Expect: the time beside the message "See you Saturday" is "09:10"
4. Change the device's time zone to Europe/Paris, and start Pond again
   Expect: "Discover" is selected in the bottom bar
5. Tap "Messages" in the bottom bar
   Expect: the title is "Messages"
6. Tap the chat with "Owen Kessler"
   Expect: the time beside the message "See you Saturday" is "01:10"
