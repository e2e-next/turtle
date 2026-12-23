---
id: POND-CHECKOUT-I01
priority: P0
source: demo/server/API.md, POST /orders
---
## Scenario
The customer places an order. The server takes it, but its answer never reaches the App, and the
customer tries again.

## Expected behavior
1. The customer is told that the order didn't go through, and can try again
2. The second try carries the same idempotency key as the first, so the server can tell that it is
   the same order
3. The customer ends with one order, the one the server took the first time
