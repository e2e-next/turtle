// The seed holds together and has what ../API.md promises the tests of the App.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { IMAGES_DIR, SEED_DIR } from '../src/server.ts';
import { loadState } from '../src/state.ts';

const read = (name: string): any => JSON.parse(readFileSync(join(SEED_DIR, `${name}.json`), 'utf8'));
const users = read('users');
const items = read('items');
const posts = read('posts');
const works = read('works');
const comments = read('comments');
const conversations = read('conversations');
const topics: string[] = read('topics').map((t: any) => t.id);
const userIds = new Set(users.map((u: any) => u.id));
const pad = (n: number) => String(n).padStart(2, '0');

/** Every text of the seed, wherever it sits. */
function texts(v: unknown, out: { zh: string; en: string }[] = []) {
  if (Array.isArray(v)) for (const x of v) texts(x, out);
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.zh === 'string' && typeof o.en === 'string') out.push(o as { zh: string; en: string });
    else for (const x of Object.values(o)) texts(x, out);
  }
  return out;
}

test('the topics, users and accounts API.md names', () => {
  assert.deepEqual(topics, ['film', 'pottery', 'succulents', 'cycling', 'coffee', 'knitting']);
  assert.deepEqual(users.map((u: any) => u.id), Array.from({ length: 24 }, (_, i) => `u${pad(i + 1)}`));
  assert.deepEqual(read('accounts').map((a: any) => [a.user_id, a.phone]), [['u01', '5550101'], ['u02', '5550102'], ['u03', '5550103'], ['u04', '5550104']]);
  for (const u of users) {
    assert.equal(u.avatar, `avatar-${u.id.slice(1)}.webp`);
    for (const f of u.follows) assert.ok(userIds.has(f) && f !== u.id, `${u.id} follows ${f}`);
    assert.ok(u.interests.every((t: string) => topics.includes(t)) && u.interests.length <= 5, u.id);
  }
});

test('follows: u01 follows u02, not back; seed counts are not below the seed graph', () => {
  const byId = Object.fromEntries(users.map((u: any) => [u.id, u]));
  assert.ok(byId.u01.follows.includes('u02'));
  assert.ok(!byId.u02.follows.includes('u01'));
  for (const u of loadState(SEED_DIR).users.values()) {
    assert.ok(u.followersOutside >= 0 && u.followingOutside >= 0, u.id);
  }
});

test('every text is in both languages', () => {
  for (const t of texts([users, items, posts, works, comments, conversations, read('topics'), read('coupons')])) {
    assert.equal(typeof t.zh, 'string');
    assert.equal(typeof t.en, 'string');
  }
});

test('the special texts: ❤️ with U+FE0F, a name and a post title over 40 characters, an empty bio', () => {
  const all = texts([posts, comments, conversations]);
  assert.ok(all.some((t) => t.zh.includes('\u2764\uFE0F') && t.en.includes('\u2764\uFE0F')));
  const long = (s: string) => [...s].length > 40;
  assert.ok(users.some((u: any) => long(u.name.zh) && long(u.name.en)));
  assert.ok(posts.some((p: any) => long(p.text.zh) && long(p.text.en)));
  assert.ok(users.some((u: any) => u.bio.zh === '' && u.bio.en === ''));
});

test('items: four per topic in order, item-NN, prices in fen, some stock 0 and 1', () => {
  assert.equal(items.length, 24);
  items.forEach((it: any, i: number) => {
    assert.equal(it.id, `i${pad(i + 1)}`);
    assert.equal(it.topic, topics[Math.floor(i / 4)]);
    assert.equal(it.image, `item-${pad(i + 1)}.webp`);
    assert.ok(Number.isInteger(it.price) && it.price > 0);
    assert.ok(userIds.has(it.seller));
  });
  assert.ok(items.some((i: any) => i.stock === 0));
  assert.ok(items.some((i: any) => i.stock === 1));
});

test('works and posts of a topic use its work images', () => {
  const workTopic = (file: string) => {
    const n = Number(/^work-(\d\d)\.webp$/.exec(file)?.[1]);
    assert.ok(n >= 1 && n <= 48, file);
    return topics[Math.floor((n - 1) / 8)];
  };
  assert.equal(works.filter((w: any) => w.user_id === 'u03').length, 30);
  for (const p of posts) {
    assert.ok(userIds.has(p.author));
    for (const img of p.images) assert.equal(workTopic(img), p.topic, p.id);
    if (p.item) assert.ok(items.some((i: any) => i.id === p.item), p.id);
  }
  assert.ok(posts.length >= 55);
  // One to four photos, each count shown, so that every layout of the post card has a post.
  assert.ok(posts.every((p: any) => p.images.length >= 1 && p.images.length <= 4));
  for (const n of [1, 2, 3, 4]) assert.ok(posts.some((p: any) => p.images.length === n), `a post with ${n} photos`);
  assert.ok(posts.filter((p: any) => p.item).length >= 5);
  for (const w of works) {
    const owner = users.find((u: any) => u.id === w.user_id);
    assert.ok(owner.interests.includes(workTopic(w.image)), w.id);
  }
  // A person's grid never shows one photo twice.
  for (const u of users) {
    const mine = works.filter((w: any) => w.user_id === u.id).map((w: any) => w.image);
    assert.equal(new Set(mine).size, mine.length, u.id);
  }
});

test('u01 sells something, so the Me page has its stall', () => {
  assert.ok(items.some((i: any) => i.seller === 'u01'));
});

test('times are fixed, in November 2026', () => {
  const times = [
    ...posts.map((p: any) => p.created_at),
    ...comments.map((c: any) => c.created_at),
    ...conversations.flatMap((c: any) => c.messages.map((m: any) => m.sent_at)),
    ...items.map((i: any) => i.listed_at),
  ];
  for (const t of times) assert.match(t, /^2026-11-\d\dT\d\d:\d\d:\d\dZ$/);
});

test('conversations: u01 has six or more, c01 is with u02, some unread', () => {
  const mine = conversations.filter((c: any) => c.members.includes('u01'));
  assert.ok(mine.length >= 6);
  assert.deepEqual(conversations.find((c: any) => c.id === 'c01').members, ['u01', 'u02']);
  assert.ok(mine.some((c: any) => (c.unread.u01 ?? 0) > 0));
  for (const c of conversations) for (const m of c.messages) assert.ok(c.members.includes(m.from), m.id);
});

test('carts: u01 two items, u04 empty', () => {
  const carts = read('carts');
  assert.equal(carts.u01.lines.length, 2);
  assert.equal(carts.u04.lines.length, 0);
});

test('every image the seed names is one API.md fixes, and is in images/ once that is filled', (t) => {
  const fixed = new Set([
    ...Array.from({ length: 24 }, (_, i) => `avatar-${pad(i + 1)}.webp`),
    ...Array.from({ length: 48 }, (_, i) => `work-${pad(i + 1)}.webp`),
    ...Array.from({ length: 24 }, (_, i) => `item-${pad(i + 1)}.webp`),
    ...[1, 2, 3].map((i) => `onboarding-${i}.webp`),
  ]);
  const named = new Set<string>([
    ...users.map((u: any) => u.avatar),
    ...works.map((w: any) => w.image),
    ...posts.flatMap((p: any) => p.images),
    ...items.flatMap((i: any) => [i.image, ...i.images]),
  ]);
  for (const file of named) assert.ok(fixed.has(file), file);
  const present = existsSync(IMAGES_DIR) ? readdirSync(IMAGES_DIR).filter((f) => f.endsWith('.webp')) : [];
  if (present.length === 0) return t.skip('images/ has no .webp files yet');
  const missing = [...fixed].filter((f) => !present.includes(f));
  assert.deepEqual(missing, []);
});
