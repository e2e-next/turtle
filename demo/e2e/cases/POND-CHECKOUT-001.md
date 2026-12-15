---
id: POND-CHECKOUT-001
title: An order the server fails says it didn't go through
tags: [checkout, cart, p0]
devices: [android-emu, ios-sim]
network: scenarios/order-fails.scenario.json
---
## Preconditions
- Signed in as u01 (the snapshot u01), whose cart holds three items
- The server answers every order with 500 (the scenario)

## Steps
1. Start Pond
   Expect: "Discover" is selected in the bottom bar
2. Tap "Cart" in the bottom bar
   Expect: the title is "Cart"
3. Tap "Checkout"
   Expect: the title is "Delivery address" and "Place order" is disabled
4. Type "Nora Whitfield" in "Full name"
5. Type "555-0101" in "Phone number"
6. Type "12 Willow Lane" in "Street and house number"
7. Type "Portland" in "City"
8. Type "97214" in "Postcode"
   Expect: "Place order" is enabled
9. Tap "Place order"
   Expect: a dialog says "Your order didn't go through"

## Network expectations
- POST /orders is sent with address.city equal to "Portland" in the body
