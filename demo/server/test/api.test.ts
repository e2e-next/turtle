// Smoke tests for every endpoint of ../API.md, against a server on a free port.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import { createPondServer } from '../src/server.ts';

const server = createPondServer();
let base = '';

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(async () => {
  const r = await fetch(`${base}/debug/reset`, { method: 'POST' });
  assert.equal(r.status, 204);
});

interface Opts { as?: string | null; lang?: string; body?: unknown; key?: string }

async function api(method: string, path: string, { as = 'u01', lang = 'en', body, key }: Opts = {}) {
  const headers: Record<string, string> = { 'x-app-version': '1.0.0', 'x-app-language': lang };
  if (as) headers.authorization = `Bearer pond-${as}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (key !== undefined) headers['idempotency-key'] = key;
  const r = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, type: r.headers.get('content-type'), body: text ? JSON.parse(text) : null };
}
const get = (path: string, opts?: Opts) => api('GET', path, opts);
const put = (path: string, body: unknown, opts?: Opts) => api('PUT', path, { ...opts, body });
const post = (path: string, body: unknown, opts?: Opts) => api('POST', path, { ...opts, body });
const del = (path: string, opts?: Opts) => api('DELETE', path, opts);

const address = { name: 'Nora Whitfield', phone: '555-0101', line1: '12 Pond Lane', city: 'Riverside', postcode: '92501' };

describe('auth', () => {
  test('POST /auth/code: 204 for a seed phone, in any of its forms; 404 unknown_phone otherwise', async () => {
    assert.equal((await post('/auth/code', { phone: '5550101' }, { as: null })).status, 204);
    assert.equal((await post('/auth/code', { phone: '555-0104' }, { as: null })).status, 204);
    const r = await post('/auth/code', { phone: '5550199' }, { as: null });
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'unknown_phone');
  });

  test('POST /auth/login: the fixed code gives the fixed token and Me', async () => {
    const r = await post('/auth/login', { phone: '5550102', code: '246810' }, { as: null });
    assert.equal(r.status, 200);
    assert.match(r.type ?? '', /^application\/json/);
    assert.equal(r.body.access_token, 'pond-u02');
    assert.equal(r.body.user.id, 'u02');
    assert.equal(r.body.user.phone, '5550102');
    assert.deepEqual(Object.keys(r.body.user.settings.notifications).sort(), ['comments', 'likes', 'messages', 'orders']);
  });

  test('POST /auth/login: 401 wrong_code with a message in the request language', async () => {
    const en = await post('/auth/login', { phone: '5550101', code: '000000' }, { as: null });
    assert.equal(en.status, 401);
    assert.equal(en.body.error, 'wrong_code');
    assert.equal(en.body.message, "That code isn't right.");
    const zh = await post('/auth/login', { phone: '5550101', code: '000000' }, { as: null, lang: 'zh' });
    assert.equal(zh.body.message, '验证码不对');
  });

  test('no or a bad token: 401 unauthorized on every signed-in endpoint', async () => {
    for (const path of ['/me', '/feed', '/cart', '/conversations', '/items', '/prompts', '/recommendations']) {
      const r = await get(path, { as: null });
      assert.equal(r.status, 401, path);
      assert.equal(r.body.error, 'unauthorized');
    }
    assert.equal((await get('/me', { as: 'u05' })).status, 401);
  });

  test('a malformed JSON body: 400 bad_request', async () => {
    const r = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).error, 'bad_request');
  });

  test('an unknown path: 404 not_found', async () => {
    const r = await get('/nowhere');
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'not_found');
  });
});

describe('language', () => {
  test('x-app-language picks the texts; zh when missing or anything else', async () => {
    const en = await get('/users/u02', { lang: 'en' });
    const zh = await get('/users/u02', { lang: 'zh' });
    const other = await get('/users/u02', { lang: 'fr' });
    assert.equal(en.body.name, 'Owen Kessler');
    assert.equal(zh.body.name, '欧文·凯斯勒');
    assert.equal(other.body.name, '欧文·凯斯勒');
    const r = await fetch(`${base}/items/i01`, { headers: { authorization: 'Bearer pond-u01' } });
    assert.equal((await r.json()).title, '半格胶片相机');
  });

  test('error messages follow the language too', async () => {
    const r = await post('/cart/coupons', { code: 'NOPE' }, { lang: 'zh' });
    assert.equal(r.body.message, '没有这张券');
  });
});

describe('me', () => {
  test('GET /me', async () => {
    const r = await get('/me');
    assert.equal(r.status, 200);
    assert.equal(r.body.id, 'u01');
    assert.equal(r.body.birthday, '1996-04-12');
    assert.equal(r.body.followed_by_me, false);
  });

  test('u04 has an empty bio', async () => {
    assert.equal((await get('/me', { as: 'u04' })).body.bio, '');
  });

  test('PUT /me/profile changes what it is given', async () => {
    const r = await put('/me/profile', { name: '  Nora  ', bio: 'New bio', birthday: null, interests: ['film', 'knitting'] });
    assert.equal(r.status, 200);
    assert.equal(r.body.name, 'Nora');
    assert.equal(r.body.bio, 'New bio');
    assert.equal(r.body.birthday, null);
    assert.deepEqual(r.body.interests, ['film', 'knitting']);
    assert.equal((await get('/me', { lang: 'zh' })).body.name, 'Nora');
  });

  test('PUT /me/profile: 422 invalid for an empty name or more than 5 interests, and nothing changes', async () => {
    const empty = await put('/me/profile', { name: ' ', bio: 'x' });
    assert.equal(empty.status, 422);
    assert.equal(empty.body.error, 'invalid');
    const many = await put('/me/profile', { interests: ['film', 'pottery', 'succulents', 'cycling', 'coffee', 'knitting'] });
    assert.equal(many.status, 422);
    assert.equal(many.body.error, 'invalid');
    assert.equal((await put('/me/profile', { interests: ['gardening'] })).status, 422);
    assert.equal((await put('/me/profile', { birthday: '2026-02-30' })).status, 422);
    assert.notEqual((await get('/me')).body.bio, 'x');
  });

  test('PUT /me/settings merges the notifications', async () => {
    const r = await put('/me/settings', { notifications: { likes: false } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.settings.notifications, { likes: false, comments: true, messages: true, orders: true });
    assert.equal((await put('/me/settings', { notifications: { likes: 'no' } })).status, 422);
    assert.equal((await put('/me/settings', { notifications: { sounds: true } })).status, 422);
  });
});

describe('recommendations', () => {
  test('GET /recommendations: users the caller does not follow, with a cover and works', async () => {
    const r = await get('/recommendations');
    assert.equal(r.status, 200);
    const ids = r.body.items.map((x: any) => x.user.id);
    assert.ok(!ids.includes('u01'));
    for (const followed of ['u02', 'u05', 'u06', 'u08', 'u17', 'u18']) assert.ok(!ids.includes(followed), followed);
    const first = r.body.items[0];
    assert.match(first.cover, /^\/images\/work-\d\d\.webp$/);
    assert.ok(first.works.length > 0);
    assert.equal(first.user.followed_by_me, false);
  });

  test('no two cards in a row share a photo, for every account', async () => {
    let accounts = 0;
    for (let n = 1; n <= 24; n++) {
      const as = `u${String(n).padStart(2, '0')}`;
      const r = await get('/recommendations', { as });
      if (r.status === 401) continue;
      accounts++;
      const items = r.body.items;
      for (let i = 1; i < items.length; i++) {
        const before = new Set([items[i - 1].cover, ...items[i - 1].works]);
        const shared = [items[i].cover, ...items[i].works].filter((p: string) => before.has(p));
        assert.deepEqual(shared, [], `${as}: ${items[i - 1].user.id} then ${items[i].user.id}`);
      }
    }
    assert.ok(accounts >= 4);
  });

  test('u02 sees u01; liking u01 makes them mutual', async () => {
    const r = await get('/recommendations', { as: 'u02' });
    assert.ok(r.body.items.some((x: any) => x.user.id === 'u01'));
    const like = await post('/recommendations/u01/action', { action: 'like' }, { as: 'u02' });
    assert.equal(like.status, 200);
    assert.deepEqual(like.body, { mutual: true });
    assert.equal((await get('/users/u02')).body.follows_me, true);
    assert.ok(!(await get('/recommendations', { as: 'u02' })).body.items.some((x: any) => x.user.id === 'u01'));
  });

  test('a like that is not returned, and a skip', async () => {
    assert.deepEqual((await post('/recommendations/u04/action', { action: 'like' })).body, { mutual: false });
    assert.deepEqual((await post('/recommendations/u09/action', { action: 'skip' })).body, { mutual: false });
    assert.equal((await get('/users/u09')).body.followed_by_me, false);
    assert.equal((await post('/recommendations/u09/action', { action: 'maybe' })).status, 422);
    assert.equal((await post('/recommendations/u99/action', { action: 'like' })).status, 404);
  });
});

describe('feed and posts', () => {
  test('GET /feed?tab=latest pages 10 at a time over every post, newest first', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r = await get(`/feed?tab=latest${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      assert.equal(r.status, 200);
      assert.ok(r.body.items.length <= 10);
      seen.push(...r.body.items.map((p: any) => p.created_at));
      cursor = r.body.next_cursor;
      pages += 1;
    } while (cursor);
    assert.equal(seen.length, 60);
    assert.equal(pages, 6);
    assert.deepEqual(seen, [...seen].sort().reverse());
  });

  test('GET /feed?tab=following: only people the caller follows; an empty cursor is the first page', async () => {
    const r = await get('/feed?tab=following&cursor=');
    assert.equal(r.body.items.length, 10);
    const allowed = ['u02', 'u05', 'u06', 'u08', 'u17', 'u18'];
    assert.ok(r.body.items.every((p: any) => allowed.includes(p.author.id)));
    assert.notEqual(r.body.next_cursor, null);
    const second = await get(`/feed?tab=following&cursor=${r.body.next_cursor}`);
    assert.ok(second.body.items.length > 0);
    assert.deepEqual((await get('/feed?tab=following', { as: 'u04' })).body, { items: [], next_cursor: null });
  });

  test('GET /feed: 422 for an unknown tab or a bad cursor', async () => {
    assert.equal((await get('/feed?tab=popular')).status, 422);
    assert.equal((await get('/feed?tab=latest&cursor=xyz')).status, 422);
  });

  test('a post carries its item', async () => {
    const r = await get('/feed?tab=latest');
    const all = [...r.body.items];
    let cursor = r.body.next_cursor;
    while (cursor) {
      const next = await get(`/feed?tab=latest&cursor=${cursor}`);
      all.push(...next.body.items);
      cursor = next.body.next_cursor;
    }
    const withItem = all.filter((p) => p.item);
    assert.ok(withItem.length >= 5);
    assert.deepEqual(Object.keys(withItem[0].item).sort(), ['id', 'image', 'price', 'title']);
  });

  test('PUT /posts/{id}/like toggles once', async () => {
    const on = await put('/posts/p01/like', { liked: true });
    assert.deepEqual(on.body, { liked: true, like_count: 215 });
    assert.deepEqual((await put('/posts/p01/like', { liked: true })).body, { liked: true, like_count: 215 });
    assert.deepEqual((await put('/posts/p01/like', { liked: false })).body, { liked: false, like_count: 214 });
    assert.equal((await put('/posts/p99/like', { liked: true })).status, 404);
    assert.equal((await put('/posts/p01/like', {})).status, 422);
  });

  test('comments: list oldest first, add one', async () => {
    const list = await get('/posts/p01/comments');
    assert.equal(list.status, 200);
    assert.equal(list.body.items.length, 3);
    assert.equal(list.body.items[0].author.id, 'u06');
    const added = await post('/posts/p01/comments', { text: 'Lovely!' });
    assert.equal(added.status, 201);
    assert.equal(added.body.text, 'Lovely!');
    assert.equal(added.body.author.id, 'u01');
    assert.equal((await get('/posts/p01/comments')).body.items.length, 4);
    assert.equal((await post('/posts/p01/comments', { text: '  ' })).status, 422);
    assert.equal((await get('/posts/p99/comments')).status, 404);
  });
});

describe('users', () => {
  test('GET /users/{id} with the stall', async () => {
    const r = await get('/users/u02');
    assert.equal(r.status, 200);
    assert.equal(r.body.followed_by_me, true);
    assert.equal(r.body.follows_me, false);
    assert.deepEqual(r.body.stall.map((i: any) => i.id), ['i05']);
    assert.equal((await get('/users/u99')).status, 404);
  });

  test('GET /users/u03/works: 30 works in two pages of 15', async () => {
    const first = await get('/users/u03/works');
    assert.equal(first.body.items.length, 15);
    assert.notEqual(first.body.next_cursor, null);
    const second = await get(`/users/u03/works?cursor=${first.body.next_cursor}`);
    assert.equal(second.body.items.length, 15);
    assert.equal(second.body.next_cursor, null);
    assert.deepEqual(Object.keys(first.body.items[0]).sort(), ['id', 'image', 'title']);
  });

  test('POST /users/{id}/follow and back', async () => {
    const on = await post('/users/u03/follow', { follow: true });
    assert.deepEqual(on.body, { followed_by_me: true, follows_me: true, followers: 2876 });
    const off = await post('/users/u03/follow', { follow: false });
    assert.deepEqual(off.body, { followed_by_me: false, follows_me: true, followers: 2875 });
    assert.equal((await post('/users/u01/follow', { follow: true })).status, 422);
  });
});

describe('conversations', () => {
  test('GET /conversations: u01 has at least six, latest first, some unread', async () => {
    const r = await get('/conversations');
    assert.ok(r.body.items.length >= 6);
    const times = r.body.items.map((c: any) => c.last_message.sent_at);
    assert.deepEqual(times, [...times].sort().reverse());
    assert.ok(r.body.items.some((c: any) => c.unread > 0));
    const c01 = r.body.items.find((c: any) => c.id === 'c01');
    assert.equal(c01.peer.id, 'u02');
    assert.equal((await get('/conversations', { as: 'u04' })).body.items.length, 0);
  });

  test('reading marks a conversation read', async () => {
    const before = (await get('/conversations')).body.items.find((c: any) => c.id === 'c05');
    assert.equal(before.unread, 3);
    const msgs = await get('/conversations/c05/messages');
    assert.equal(msgs.body.items.length, 4);
    const afterRead = (await get('/conversations')).body.items.find((c: any) => c.id === 'c05');
    assert.equal(afterRead.unread, 0);
  });

  test('c01 holds ❤️ with U+FE0F', async () => {
    const r = await get('/conversations/c01/messages');
    assert.ok(r.body.items.some((m: any) => m.text.includes('\u2764\uFE0F')));
  });

  test('a message from u01 reaches u02, with after', async () => {
    const seen = (await get('/conversations/c01/messages', { as: 'u02' })).body.items;
    const last = seen[seen.length - 1].id;
    const sent = await post('/conversations/c01/messages', { text: 'On my way' });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.from, 'u01');
    assert.match(sent.body.sent_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    const listB = (await get('/conversations', { as: 'u02' })).body.items;
    assert.equal(listB[0].id, 'c01');
    assert.equal(listB[0].unread, 1);
    const newer = await get(`/conversations/c01/messages?after=${last}`, { as: 'u02' });
    assert.deepEqual(newer.body.items.map((m: any) => m.text), ['On my way']);
    const none = await get(`/conversations/c01/messages?after=${sent.body.id}`, { as: 'u02' });
    assert.deepEqual(none.body.items, []);
  });

  test('another person’s conversation is not found; empty text is invalid', async () => {
    assert.equal((await get('/conversations/c09/messages')).status, 404);
    assert.equal((await post('/conversations/c01/messages', { text: '' })).status, 422);
    assert.equal((await get('/conversations/c01/messages?after=m999')).status, 422);
  });
});

describe('items', () => {
  test('GET /items pages 10 at a time', async () => {
    const first = await get('/items');
    assert.equal(first.body.items.length, 10);
    const second = await get(`/items?cursor=${first.body.next_cursor}`);
    const third = await get(`/items?cursor=${second.body.next_cursor}`);
    assert.equal(third.body.items.length, 4);
    assert.equal(third.body.next_cursor, null);
    const item = first.body.items[0];
    assert.deepEqual(Object.keys(item).sort(), ['description', 'id', 'image', 'images', 'price', 'seller', 'stock', 'title', 'topic']);
  });

  test('GET /items filters by topic, max_price and in_stock', async () => {
    const film = await get('/items?topic=film');
    assert.equal(film.body.items.length, 4);
    assert.ok(film.body.items.every((i: any) => i.topic === 'film'));
    const cheap = await get('/items?max_price=6500');
    assert.ok(cheap.body.items.length > 0 && cheap.body.items.every((i: any) => i.price <= 6500));
    const inStock = await get('/items?topic=film&in_stock=true');
    assert.ok(inStock.body.items.every((i: any) => i.stock > 0));
    assert.equal(inStock.body.items.length, 3);
    assert.equal((await get('/items?topic=gardening')).status, 422);
    assert.equal((await get('/items?max_price=cheap')).status, 422);
  });

  test('GET /items/{id}', async () => {
    const r = await get('/items/i05');
    assert.equal(r.body.title, 'Wheel-thrown coffee cup, ash-white glaze');
    assert.equal(r.body.seller.id, 'u02');
    assert.equal(r.body.image, '/images/item-05.webp');
    assert.equal((await get('/items/i99')).status, 404);
  });
});

describe('cart and coupons', () => {
  test('GET /cart: u01 has two items, u04 none', async () => {
    const r = await get('/cart');
    assert.equal(r.body.items.length, 2);
    assert.equal(r.body.subtotal, 6500 * 2 + 12800);
    assert.equal(r.body.count, 3);
    assert.equal(r.body.discount, 0);
    assert.equal(r.body.total, r.body.subtotal);
    assert.equal(r.body.available_coupons.length, 3);
    const empty = await get('/cart', { as: 'u04' });
    assert.deepEqual({ ...empty.body, available_coupons: [] }, { items: [], coupons: [], available_coupons: [], subtotal: 0, discount: 0, total: 0, count: 0 });
  });

  test('PUT /cart/items sets the quantity, 0 removes, beyond the stock is 409', async () => {
    const add = await put('/cart/items/i13', { quantity: 2 }, { as: 'u04' });
    assert.equal(add.status, 200);
    assert.equal(add.body.count, 2);
    assert.equal(add.body.items[0].item.id, 'i13');
    assert.equal((await put('/cart/items/i13', { quantity: 3 }, { as: 'u04' })).body.count, 3);
    const tooMany = await put('/cart/items/i06', { quantity: 2 }, { as: 'u04' });
    assert.equal(tooMany.status, 409);
    assert.equal(tooMany.body.error, 'out_of_stock');
    assert.equal(tooMany.body.item_id, 'i06');
    assert.equal((await put('/cart/items/i03', { quantity: 1 }, { as: 'u04' })).status, 409);
    assert.equal((await put('/cart/items/i13', { quantity: 0 }, { as: 'u04' })).body.count, 0);
    assert.equal((await put('/cart/items/i13', { quantity: -1 }, { as: 'u04' })).status, 422);
    assert.equal((await put('/cart/items/i99', { quantity: 1 }, { as: 'u04' })).status, 404);
  });

  test('DELETE /cart/items/{id}', async () => {
    const r = await del('/cart/items/i02');
    assert.deepEqual(r.body.items.map((l: any) => l.item.id), ['i05']);
  });

  test('coupons: threshold, the limit of two, unknown, removal', async () => {
    const below = await post('/cart/coupons', { code: 'POND30' });
    assert.equal(below.status, 422);
    assert.equal(below.body.error, 'coupon_threshold');
    const one = await post('/cart/coupons', { code: 'pond10' });
    assert.equal(one.status, 200);
    assert.deepEqual(one.body.coupons.map((c: any) => c.code), ['POND10']);
    assert.equal(one.body.discount, 1000);
    const two = await post('/cart/coupons', { code: 'FILM20' });
    assert.equal(two.body.discount, 3000);
    assert.equal(two.body.total, 25800 - 3000);
    assert.deepEqual(two.body.available_coupons.map((c: any) => c.code), ['POND30']);
    const third = await post('/cart/coupons', { code: 'POND30' });
    assert.equal(third.status, 409);
    assert.equal(third.body.error, 'coupon_limit');
    const unknown = await post('/cart/coupons', { code: 'FREE100' });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.error, 'unknown_coupon');
    const removed = await del('/cart/coupons/POND10');
    assert.deepEqual(removed.body.coupons.map((c: any) => c.code), ['FILM20']);
    assert.equal(removed.body.discount, 2000);
  });

  test('a coupon comes off when the cart drops below its threshold', async () => {
    await post('/cart/coupons', { code: 'FILM20' });
    const r = await put('/cart/items/i02', { quantity: 1 });
    assert.equal(r.body.subtotal, 19300);
    assert.deepEqual(r.body.coupons, []);
  });
});

describe('orders', () => {
  test('POST /orders: 201, the total, stock goes down and the cart is emptied', async () => {
    await post('/cart/coupons', { code: 'POND10' });
    const r = await post('/orders', { address, note: 'Leave it at the door' });
    assert.equal(r.status, 201);
    assert.match(r.body.id, /^o\d+$/);
    assert.equal(r.body.total, 25800 - 1000);
    const cart = (await get('/cart')).body;
    assert.equal(cart.count, 0);
    assert.deepEqual(cart.coupons, []);
    assert.equal((await get('/items/i02')).body.stock, 18);
  });

  test('POST /orders: sent again with its idempotency-key, the same order, and the stock goes down once', async () => {
    const first = await post('/orders', { address }, { key: 'k1' });
    assert.equal(first.status, 201);
    assert.deepEqual(await post('/orders', { address }, { key: 'k1' }), first);
    assert.equal((await get('/items/i02')).body.stock, 18);
    // Another key, none, or another user's: an order of its own, of a cart that is empty now
    assert.equal((await post('/orders', { address }, { key: 'k2' })).status, 422);
    assert.equal((await post('/orders', { address })).status, 422);
    assert.notEqual((await post('/orders', { address }, { as: 'u02', key: 'k1' })).body.id, first.body.id);
  });

  test('POST /orders: 422 invalid when a field is empty or the cart is', async () => {
    const r = await post('/orders', { address: { ...address, city: ' ' } });
    assert.equal(r.status, 422);
    assert.equal(r.body.error, 'invalid');
    assert.equal((await post('/orders', {})).status, 422);
    assert.equal((await post('/orders', { address }, { as: 'u04' })).status, 422);
  });

  test('POST /orders: 409 out_of_stock with the item when someone bought it first', async () => {
    await put('/cart/items/i06', { quantity: 1 }, { as: 'u03' });
    await put('/cart/items/i06', { quantity: 1 }, { as: 'u04' });
    assert.equal((await post('/orders', { address }, { as: 'u03' })).status, 201);
    const r = await post('/orders', { address }, { as: 'u04' });
    assert.equal(r.status, 409);
    assert.equal(r.body.error, 'out_of_stock');
    assert.equal(r.body.item_id, 'i06');
    assert.equal((await get('/cart', { as: 'u04' })).body.count, 1);
  });
});

describe('prompts, images, reset', () => {
  test('GET /prompts: both off in the seed', async () => {
    assert.deepEqual((await get('/prompts')).body, { rate_us: false, promo: null });
  });

  test('GET /images: no token needed; 404 for a missing file or a path outside', async () => {
    const missing = await fetch(`${base}/images/nothing-here.webp`);
    assert.equal(missing.status, 404);
    const outside = await fetch(`${base}/images/..%2Fpackage.json`);
    assert.equal(outside.status, 404);
  });

  test('POST /debug/reset puts everything back to the seed', async () => {
    await put('/posts/p01/like', { liked: true });
    await post('/posts/p01/comments', { text: 'Gone after reset' });
    await post('/conversations/c01/messages', { text: 'Gone too' });
    await put('/me/profile', { name: 'Someone else' });
    await post('/users/u03/follow', { follow: true });
    await post('/orders', { address });
    await put('/me/settings', { notifications: { orders: false } });

    assert.equal((await fetch(`${base}/debug/reset`, { method: 'POST' })).status, 204);

    assert.equal((await get('/feed?tab=latest')).body.items.find((p: any) => p.id === 'p01')?.liked ?? false, false);
    assert.equal((await get('/posts/p01/comments')).body.items.length, 3);
    assert.equal((await get('/conversations/c01/messages')).body.items.length, 6);
    const me = (await get('/me')).body;
    assert.equal(me.name, 'Nora Whitfield');
    assert.equal(me.settings.notifications.orders, true);
    assert.equal((await get('/users/u03')).body.followed_by_me, false);
    assert.equal((await get('/cart')).body.count, 3);
    assert.equal((await get('/items/i02')).body.stock, 20);
    // The fixed token still works after a reset.
    assert.equal((await get('/me', { as: 'u02' })).status, 200);
  });
});
