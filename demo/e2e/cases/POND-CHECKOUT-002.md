---
id: POND-CHECKOUT-002
title: An order tried again after its answer was lost is still one order
tags: [checkout, cart, p0]
devices: [android-emu, ios-sim]
intent: [POND-CHECKOUT-I01#1, POND-CHECKOUT-I01#2, POND-CHECKOUT-I01#3]
---
## Preconditions
- Signed in as u01 (the snapshot u01), whose cart holds three items

## Steps
1. Start Pond
   Expect: "Discover" is selected in the bottom bar
2. Tap "Cart" in the bottom bar
   Expect: the title is "Cart"
3. Tap "Checkout"
   Expect: the title is "Delivery address"
4. Type "Nora Whitfield" in "Full name"
5. Type "555-0101" in "Phone number"
6. Type "12 Willow Lane" in "Street and house number"
7. Type "Portland" in "City"
8. Type "97214" in "Postcode"
   Expect: "Place order" is enabled
9. Tap "Place order"; the server takes the order, but its answer doesn't come before Pond gives up
   Expect: a dialog says "Your order didn't go through"
10. The network is back; tap "Try again"
    Expect: the page says the order is in, with the order id the server gave in step 9

## Network expectations
- Step 9: POST /orders is sent, and the server answers 201
- Step 10: POST /orders is sent again, with the same idempotency-key header as in step 9
- Step 10: the server answers 201
