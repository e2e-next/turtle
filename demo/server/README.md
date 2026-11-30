# Pond server

Pond's backend: every endpoint of [`API.md`](API.md), in memory, built from `seed/*.json`. TypeScript run directly by Node 24 (type stripping), `node:http`, no dependencies.

## Run

```sh
npm start                 # http://127.0.0.1:8787; PORT and HOST change it
npm test                  # smoke tests of every endpoint, on a free port
curl -X POST http://127.0.0.1:8787/debug/reset    # everything back to the seed, 204
```

There is nothing to install. Reset before a full run of `../e2e/`: whatever the App did (likes, messages, orders, profile edits) lives until the next reset or restart. Editing `seed/*.json` takes effect on the next reset.

## Seed accounts

The code is always **246810**. Tokens are fixed (`pond-u01` … `pond-u04`), so a signed-in App stays signed in across resets.

| Phone | User | What it has |
|---|---|---|
| 555-0101 | u01 周小满 / Zhou Xiaoman | follows 6 people; 7 conversations, 3 with unread messages; cart with 2 items (¥258.00) |
| 555-0102 | u02 陈屿 / Chen Yu | the other end of `c01`; does not follow u01, so liking u01 in recommendations is mutual |
| 555-0103 | u03 林知夏 / Lin Zhixia | 30 works (two pages); follows u01, so u01 liking u03 is mutual |
| 555-0104 | u04 何亦舟 / He Yizhou | the fresh account: empty bio, no interests, follows nobody, no conversations, empty cart |

The phone may be sent with or without the dash. u05–u24 post, sell and chat but do not sign in.

## Things the App's tests can count on

- Coupons: `POND10` (满 100 减 10), `POND30` (满 300 减 30), `FILM20` (满 200 减 20); codes are case-insensitive. u01's cart (¥258) takes POND10 and FILM20, and POND30 is below its threshold.
- Stock: `i03`, `i08`, `i16`, `i20`, `i24` are sold out; `i01`, `i04`, `i06`, `i11`, `i14`, `i18`, `i23` have one left.
- Special texts: `❤️` with U+FE0F in `c01` and in posts and comments; u17's name and post `p05` are over 40 characters in both languages; u04's bio is empty.
- `GET /prompts` is `{rate_us: false, promo: null}`; scenarios turn them on.

## Behaviour API.md leaves open

- A coupon comes off the cart by itself when the subtotal drops below its threshold. `available_coupons` lists every coupon not applied, whether or not the cart reaches it.
- Reading a conversation's messages marks it read with or without `after`, so polling an open chat keeps its unread count at 0.
- `GET /feed` without `tab` is `latest`. `following` holds the posts of the people the caller follows, not the caller's own.
- A wrong `cursor`, an unknown `after`, an unknown `topic`, and malformed bodies answer `422 invalid` (a body that is not JSON, `400 bad_request`). An unknown id is `404 not_found`.
- `409 out_of_stock` also carries `item_id` on `PUT /cart/items/{id}`, and its message names the item.
- Order ids are `o1001`, `o1002`, … from each reset.

## Layout

- `src/main.ts` starts it; `src/server.ts` the routes and views; `src/state.ts` loads the seed; `src/messages.ts` the error messages in both languages.
- `seed/`: `users`, `accounts` (the four who sign in), `topics`, `works`, `posts`, `comments`, `items`, `conversations`, `carts`, `coupons`, `prompts`. Texts are `{"zh": …, "en": …}`; images are file names in `images/`.
- `images/`: served at `/images/<file>`; see `images/images.json` and `../design/SOURCES.md`.
