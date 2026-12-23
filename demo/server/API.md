# Pond API

The contract between `demo/server` and the App. The App calls `https://api.pond.test`; tunnel's base rules send that host to this server at `http://127.0.0.1:8787` (see `../e2e/README.md`).

## Conventions

- JSON in and out, `content-type: application/json`. Field names are snake_case.
- Every request from the App carries `x-app-version` (e.g. `1.0.0`) and `x-app-language` (`zh` or `en`). Texts in the seed exist in both languages; the server answers in the one the header asks for, `zh` when it is missing or anything else.
- Signed in: `authorization: Bearer <access_token>`. Without a valid token every endpoint but `/auth/*`, `/images/*` and `/debug/*` answers `401 {"error": "unauthorized"}`.
- Errors: `{"error": "<code>", "message": "<text in the request's language>"}`.
- Money is an integer in fen (cents of CNY): `12800` is ¥128.00.
- Times are ISO 8601 in UTC, e.g. `2026-11-20T09:30:00Z`. The seed's times are fixed; times the server creates (a message sent, an order) are the real clock.
- Lists that page take `cursor` (absent or empty on the first page) and answer `{"items": [...], "next_cursor": "<opaque>" | null}`.
- Images are paths on this server, `/images/<file>.webp`; the App resolves them against the API's base URL.

## Seed

- **Accounts that sign in**: four, phones `5550101` to `5550104` (shown as 555-0101), users `u01` to `u04`. The code is always `246810`. Tokens are fixed, `pond-u01` … `pond-u04`, so a snapshot of a signed-in App stays good after `/debug/reset`.
- **Other users**: `u05` to `u24`, who post, sell and chat but do not sign in.
- **Interests (topics)**, ids and names: `film` 胶片 / Film, `pottery` 陶艺 / Pottery, `succulents` 多肉 / Succulents, `cycling` 骑行 / Cycling, `coffee` 咖啡 / Coffee, `knitting` 编织 / Knitting.
- **Images** (`images/`, see `images/images.json`):
  - `avatar-01.webp` … `avatar-24.webp`, user `uNN` has `avatar-NN`;
  - `work-01.webp` … `work-48.webp`, eight per topic in the order above (`work-01`–`08` film, `09`–`16` pottery, …);
  - `item-01.webp` … `item-24.webp`, four per topic in the same order;
  - `onboarding-1.webp` … `onboarding-3.webp`.
- `u01` and `u02` already have a conversation (`c01`), for two devices. `u01` follows `u02`; `u02` does not follow `u01` back, so `u02` liking `u01` from the recommendations makes them mutual. `u03` follows `u01`, so `u01` liking `u03` is mutual too. `u03` has 30 works (two pages of 15), from four interests. No one's works repeat a photo. `u01` sells one item (`i03`), so their own page has a stall. `u04`'s cart is empty; `u01`'s has two items.
- Posts have one to four photos, each count in the seed (`p50`, in `u01`'s Following, and `p21` have four).
- Texts the tests need are in the seed: an emoji followed by U+FE0F (`❤️`), a name and a post title over 40 characters, a user with an empty bio.

## Types

```
UserLite  { id, name, handle, avatar }
User      UserLite + { bio, interests: [topic id], followers, following, likes,
                       followed_by_me: bool, follows_me: bool }
Me        User + { phone, birthday: "YYYY-MM-DD" | null,
                   settings: { notifications: { likes: bool, comments: bool, messages: bool, orders: bool } } }
Post      { id, author: UserLite, text, images: [path], topic, liked: bool, like_count, comment_count,
            created_at, item: ItemLite | null }
Comment   { id, author: UserLite, text, created_at }
Work      { id, image, title }
ItemLite  { id, title, price, image }
Item      ItemLite + { images: [path], description, stock, topic, seller: UserLite }
Line      { item: ItemLite, quantity }
Coupon    { code, title, threshold, amount }         // 满 threshold 减 amount
Cart      { items: [Line], coupons: [Coupon], available_coupons: [Coupon],
            subtotal, discount, total, count }        // count: the quantity summed, for the tab's badge
Message   { id, from: user id, text, sent_at }
Conversation { id, peer: UserLite, last_message: Message, unread: int }
```

## Endpoints

| Method and path | Body | Answer |
|---|---|---|
| `POST /auth/code` | `{phone}` | `204`; `404 unknown_phone` |
| `POST /auth/login` | `{phone, code}` | `{access_token, user: Me}`; `401 wrong_code` |
| `GET /me` | | `Me` |
| `PUT /me/profile` | any of `{name, bio, birthday, interests}` | `Me`; `422 invalid` (empty name, more than 5 interests) |
| `PUT /me/settings` | `{notifications: {…any of its keys}}`, merged | `Me` |
| `GET /recommendations` | | `{items: [{user: User, cover: path, works: [path]}]}`, users the caller does not follow: the first by id, then ordered so that no two in a row share a photo |
| `POST /recommendations/{user_id}/action` | `{action: "like" \| "skip"}` | `{mutual: bool}`; like follows the user |
| `GET /feed?tab=following\|latest&cursor=` | | page of `Post`, 10 a page |
| `PUT /posts/{id}/like` | `{liked: bool}` | `{liked, like_count}` |
| `GET /posts/{id}/comments` | | `{items: [Comment]}` |
| `POST /posts/{id}/comments` | `{text}` | `Comment`, `201` |
| `GET /users/{id}` | | `User` + `{stall: [ItemLite]}` |
| `GET /users/{id}/works?cursor=` | | page of `Work`, 15 a page |
| `POST /users/{id}/follow` | `{follow: bool}` | `{followed_by_me, follows_me, followers}` |
| `GET /conversations` | | `{items: [Conversation]}`, latest first |
| `GET /conversations/{id}/messages?after=` | | `{items: [Message]}`, oldest first; with `after` (a message id) only the newer ones. Reading without `after` marks the conversation read |
| `POST /conversations/{id}/messages` | `{text}` | `Message`, `201` |
| `GET /items?cursor=&topic=&max_price=&in_stock=true` | | page of `Item`, 10 a page |
| `GET /items/{id}` | | `Item` |
| `GET /cart` | | `Cart` |
| `PUT /cart/items/{item_id}` | `{quantity}` | `Cart`; quantity 0 removes; `409 out_of_stock` beyond the stock |
| `DELETE /cart/items/{item_id}` | | `Cart` |
| `POST /cart/coupons` | `{code}` | `Cart`; `422 coupon_threshold` below its threshold; `409 coupon_limit` past two coupons; `404 unknown_coupon` |
| `DELETE /cart/coupons/{code}` | | `Cart` |
| `POST /orders` | `{address: {name, phone, line1, city, postcode}, note?}` | `201 {id, total}`; `409 out_of_stock {item_id}`; `422 invalid` (a field empty); empties the cart. With an `idempotency-key` header, an order the user already placed with that key is answered `201` with the same `{id, total}`, and nothing is ordered again |
| `GET /prompts` | | `{rate_us: bool, promo: {id, title, image} \| null}`; both off in the seed |
| `GET /images/{file}` | | the image |
| `POST /debug/reset` | | `204`, everything back to the seed. Not called by the App |

Coupons in the seed: `POND10` 满 100 减 10 (`threshold 10000, amount 1000`), `POND30` 满 300 减 30, `FILM20` 满 200 减 20.
