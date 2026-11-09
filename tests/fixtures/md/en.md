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
- 提示语：列表里有 "Alpha" 和 "Beta"

## Steps
1. 点底部导航的 "Home"
   Expect: 页面标题是 "Home"
2. 点 "Alpha" 这一行，
   等详情页打开
   Expect: 详情页显示 "Alpha"，
   并且下方有 "Beta"
3. 向上滑动列表
4. 点左上角的返回按钮
   Expect: 回到 "Home" 页面，时间是 12:30

## Network expectations
- 发出 GET /items/alpha，query 里 tab 等于 "all"
