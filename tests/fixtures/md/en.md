---
id: DEMO-001
title: 合成用例，只用来测解析
tags: [demo, p0]
devices: [android-emu]
network: scenarios/demo.scenario.json
status: draft
---
## Preconditions
- 账号已登录
- 提示语：会话列表里有 "Owen Kessler" 和 "See you Saturday"

## Steps
1. 点底部导航的 "Messages"
   Expect: 页面标题是 "Messages"
2. 点 "Owen Kessler" 这一行，
   等聊天页打开
   Expect: 聊天页显示 "Owen Kessler"，
   并且下方有 "See you Saturday"
3. 向上滑动列表
4. 点左上角的返回按钮
   Expect: 回到 "Messages" 页面，时间是 12:30

## Network expectations
- 发出 GET /conversations/c01/messages，query 里 after 等于 "m006"
