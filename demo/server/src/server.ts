// Pond's HTTP server: every endpoint of ../API.md over node:http, against the in-memory state.
import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { message } from './messages.ts';
import { loadState, type CartRec, type ConversationRec, type Lang, type MessageRec, type PostRec, type State, type Text } from './state.ts';

const here = import.meta.dirname;
export const SEED_DIR = join(here, '..', 'seed');
export const IMAGES_DIR = join(here, '..', 'images');

const CODE = '246810';
const FEED_PAGE = 10;
const WORKS_PAGE = 15;
const ITEMS_PAGE = 10;
const MAX_INTERESTS = 5;
const MAX_COUPONS = 2;
const NOTIFICATION_KEYS = ['likes', 'comments', 'messages', 'orders'];
const ADDRESS_FIELDS = ['name', 'phone', 'line1', 'city', 'postcode'];
const IMAGE_TYPES: Record<string, string> = {
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.json': 'application/json',
};

class ApiError extends Error {
  status: number;
  code: string;
  reason: string;
  text: Text | undefined;
  extra: Record<string, unknown>;
  constructor(status: number, code: string, opts: { reason?: string; text?: Text; extra?: Record<string, unknown> } = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.reason = opts.reason ?? code;
    this.text = opts.text;
    this.extra = opts.extra ?? {};
  }
}

const invalid = (reason = 'invalid') => new ApiError(422, 'invalid', { reason });
const notFound = () => new ApiError(404, 'not_found');

/**
 * Recommendation cards in an order where no two in a row show the same photo, as far as the seed
 * allows (people of one interest share its photos): the first by id, then each time, of the cards
 * sharing no photo with the one before, the one that shares photos with the most cards still to
 * place, the lowest id on a tie, so that the people of an interest are spread out rather than left
 * together at the end.
 */
function spreadPhotos<T extends { cover: string; works: string[] }>(cards: T[]): T[] {
  const shares = (a: T, b: T) => [b.cover, ...b.works].some((p) => p === a.cover || a.works.includes(p));
  const rest = [...cards];
  const out: T[] = [];
  while (rest.length > 0) {
    const prev = out.at(-1);
    const free = prev ? rest.filter((c) => !shares(prev, c)) : rest;
    const pool = free.length > 0 ? free : rest;
    let pick = pool[0];
    if (prev) {
      let most = -1;
      for (const c of pool) {
        const n = rest.filter((o) => o !== c && shares(c, o)).length;
        if (n > most) [most, pick] = [n, c];
      }
    }
    out.push(pick);
    rest.splice(rest.indexOf(pick), 1);
  }
  return out;
}

interface Ctx {
  method: string;
  path: string;
  query: URLSearchParams;
  params: string[];
  body: any;
  lang: Lang;
  me: string;
  /** The idempotency-key header, null without one */
  key: string | null;
}

interface Answer { status: number; body?: unknown }
type Handler = (ctx: Ctx) => Answer | void;

export interface PondOptions { seedDir?: string; imagesDir?: string; log?: boolean }

export function createPondServer(options: PondOptions = {}): Server {
  const seedDir = options.seedDir ?? SEED_DIR;
  const imagesDir = options.imagesDir ?? IMAGES_DIR;
  let s: State = loadState(seedDir);

  // ---- views ----------------------------------------------------------------------------------

  const t = (text: Text, lang: Lang) => (typeof text === 'string' ? text : text[lang]);
  const img = (file: string) => `/images/${file}`;

  const user = (id: string) => {
    const u = s.users.get(id);
    if (!u) throw notFound();
    return u;
  };
  const follows = (a: string, b: string) => s.follows.has(`${a}>${b}`);
  const countFollows = (id: string, dir: 'in' | 'out') => {
    let n = 0;
    for (const edge of s.follows) {
      const [a, b] = edge.split('>');
      if ((dir === 'in' ? b : a) === id) n += 1;
    }
    return n;
  };

  const userLite = (id: string, lang: Lang) => {
    const u = user(id);
    return { id: u.id, name: t(u.name, lang), handle: u.handle, avatar: img(u.avatar) };
  };
  const userFull = (id: string, viewer: string, lang: Lang) => {
    const u = user(id);
    return {
      ...userLite(id, lang),
      bio: t(u.bio, lang),
      interests: [...u.interests],
      followers: u.followersOutside + countFollows(id, 'in'),
      following: u.followingOutside + countFollows(id, 'out'),
      likes: u.likes,
      followed_by_me: follows(viewer, id),
      follows_me: follows(id, viewer),
    };
  };
  const meView = (id: string, lang: Lang) => {
    const a = s.accounts.get(id)!;
    return { ...userFull(id, id, lang), phone: a.phone, birthday: a.birthday, settings: { notifications: { ...a.notifications } } };
  };

  const itemLite = (id: string, lang: Lang) => {
    const i = s.items.get(id)!;
    return { id: i.id, title: t(i.title, lang), price: i.price, image: img(i.image) };
  };
  const itemFull = (id: string, lang: Lang) => {
    const i = s.items.get(id)!;
    return {
      ...itemLite(id, lang),
      images: i.images.map(img),
      description: t(i.description, lang),
      stock: i.stock,
      topic: i.topic,
      seller: userLite(i.seller, lang),
    };
  };

  const postView = (p: PostRec, viewer: string, lang: Lang) => ({
    id: p.id,
    author: userLite(p.author, lang),
    text: t(p.text, lang),
    images: p.images.map(img),
    topic: p.topic,
    liked: p.likedBy.has(viewer),
    like_count: p.likeCount,
    comment_count: s.comments.filter((c) => c.postId === p.id).length,
    created_at: p.createdAt,
    item: p.item ? itemLite(p.item, lang) : null,
  });

  const messageView = (m: MessageRec, lang: Lang) => ({ id: m.id, from: m.from, text: t(m.text, lang), sent_at: m.sentAt });

  const unread = (c: ConversationRec, me: string) => c.messages.slice(c.readCount[me]).filter((m) => m.from !== me).length;

  const cartOf = (me: string): CartRec => {
    let cart = s.carts.get(me);
    if (!cart) {
      cart = { lines: [], coupons: [] };
      s.carts.set(me, cart);
    }
    return cart;
  };
  const subtotal = (cart: CartRec) => cart.lines.reduce((sum, l) => sum + s.items.get(l.itemId)!.price * l.quantity, 0);
  /** A coupon whose threshold the cart no longer reaches comes off. */
  const settleCoupons = (cart: CartRec) => {
    const sub = subtotal(cart);
    cart.coupons = cart.coupons.filter((code) => s.coupons.get(code)!.threshold <= sub);
  };
  const couponView = (code: string, lang: Lang) => {
    const c = s.coupons.get(code)!;
    return { code: c.code, title: t(c.title, lang), threshold: c.threshold, amount: c.amount };
  };
  const cartView = (me: string, lang: Lang) => {
    const cart = cartOf(me);
    const sub = subtotal(cart);
    const discount = Math.min(sub, cart.coupons.reduce((sum, code) => sum + s.coupons.get(code)!.amount, 0));
    return {
      items: cart.lines.map((l) => ({ item: itemLite(l.itemId, lang), quantity: l.quantity })),
      coupons: cart.coupons.map((code) => couponView(code, lang)),
      available_coupons: [...s.coupons.keys()].filter((code) => !cart.coupons.includes(code)).map((code) => couponView(code, lang)),
      subtotal: sub,
      discount,
      total: sub - discount,
      count: cart.lines.reduce((sum, l) => sum + l.quantity, 0),
    };
  };

  // ---- paging and input -----------------------------------------------------------------------

  const page = <T, R>(all: T[], cursor: string | null, size: number, view: (x: T) => R) => {
    let start = 0;
    if (cursor) {
      const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
      const m = /^at:(\d+)$/.exec(decoded);
      if (!m) throw invalid();
      start = Number(m[1]);
    }
    const end = start + size;
    return {
      items: all.slice(start, end).map(view),
      next_cursor: end < all.length ? Buffer.from(`at:${end}`).toString('base64url') : null,
    };
  };

  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const nonEmpty = (v: unknown) => typeof v === 'string' && v.trim() !== '';
  const requireText = (body: any) => {
    if (!isObject(body) || typeof body.text !== 'string') throw invalid();
    if (body.text.trim() === '') throw invalid('text_empty');
    return body.text.trim() as string;
  };
  const requireBool = (body: any, key: string): boolean => {
    if (!isObject(body) || typeof body[key] !== 'boolean') throw invalid();
    return body[key] as boolean;
  };
  const isDate = (v: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  };
  const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const normalizePhone = (v: unknown) => (typeof v === 'string' ? v.replace(/\D/g, '') : '');
  const accountByPhone = (phone: unknown) => {
    const digits = normalizePhone(phone);
    for (const a of s.accounts.values()) if (a.phone === digits) return a;
    throw new ApiError(404, 'unknown_phone');
  };

  // ---- routes ---------------------------------------------------------------------------------

  const routes: [string, RegExp, Handler][] = [];
  const route = (method: string, pattern: string, handler: Handler) => {
    const re = new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`);
    routes.push([method, re, handler]);
  };

  route('POST', '/debug/reset', () => {
    s = loadState(seedDir);
    return { status: 204 };
  });

  route('POST', '/auth/code', ({ body }) => {
    accountByPhone(isObject(body) ? body.phone : undefined);
    return { status: 204 };
  });

  route('POST', '/auth/login', ({ body, lang }) => {
    const a = accountByPhone(isObject(body) ? body.phone : undefined);
    if (!isObject(body) || String(body.code ?? '').trim() !== CODE) throw new ApiError(401, 'wrong_code');
    return { status: 200, body: { access_token: `pond-${a.userId}`, user: meView(a.userId, lang) } };
  });

  route('GET', '/me', ({ me, lang }) => ({ status: 200, body: meView(me, lang) }));

  route('PUT', '/me/profile', ({ me, body, lang }) => {
    if (!isObject(body)) throw invalid();
    const u = user(me);
    const a = s.accounts.get(me)!;
    if ('name' in body) {
      if (typeof body.name !== 'string') throw invalid();
      if (body.name.trim() === '') throw invalid('name_empty');
    }
    if ('bio' in body && typeof body.bio !== 'string') throw invalid();
    if ('birthday' in body && body.birthday !== null && !(typeof body.birthday === 'string' && isDate(body.birthday))) throw invalid();
    let interests: string[] | undefined;
    if ('interests' in body) {
      if (!Array.isArray(body.interests) || !body.interests.every((i) => typeof i === 'string' && s.topics.includes(i))) throw invalid();
      interests = [...new Set(body.interests as string[])];
      if (interests.length > MAX_INTERESTS) throw invalid('too_many_interests');
    }
    if ('name' in body) u.name = (body.name as string).trim();
    if ('bio' in body) u.bio = (body.bio as string).trim();
    if ('birthday' in body) a.birthday = body.birthday as string | null;
    if (interests) u.interests = interests;
    return { status: 200, body: meView(me, lang) };
  });

  route('PUT', '/me/settings', ({ me, body, lang }) => {
    if (!isObject(body) || !isObject(body.notifications)) throw invalid();
    const changes = Object.entries(body.notifications);
    if (!changes.every(([k, v]) => NOTIFICATION_KEYS.includes(k) && typeof v === 'boolean')) throw invalid();
    Object.assign(s.accounts.get(me)!.notifications, Object.fromEntries(changes));
    return { status: 200, body: meView(me, lang) };
  });

  route('GET', '/recommendations', ({ me, lang }) => {
    const cards = [...s.users.keys()]
      .filter((id) => id !== me && !follows(me, id))
      .sort()
      .map((id) => {
        const works = s.works.filter((w) => w.userId === id).map((w) => img(w.image));
        return { user: userFull(id, me, lang), cover: works[0] ?? img(user(id).avatar), works: works.slice(1, 4) };
      });
    return { status: 200, body: { items: spreadPhotos(cards) } };
  });

  route('POST', '/recommendations/:id/action', ({ me, params: [id], body }) => {
    user(id);
    if (!isObject(body) || (body.action !== 'like' && body.action !== 'skip') || id === me) throw invalid();
    if (body.action === 'like') s.follows.add(`${me}>${id}`);
    return { status: 200, body: { mutual: body.action === 'like' && follows(id, me) } };
  });

  route('GET', '/feed', ({ me, query, lang }) => {
    const tab = query.get('tab') || 'latest';
    if (tab !== 'following' && tab !== 'latest') throw invalid();
    const posts = [...s.posts.values()]
      .filter((p) => tab === 'latest' || follows(me, p.author))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return { status: 200, body: page(posts, query.get('cursor'), FEED_PAGE, (p) => postView(p, me, lang)) };
  });

  const post = (id: string) => {
    const p = s.posts.get(id);
    if (!p) throw notFound();
    return p;
  };

  route('PUT', '/posts/:id/like', ({ me, params: [id], body }) => {
    const p = post(id);
    const liked = requireBool(body, 'liked');
    if (liked && !p.likedBy.has(me)) {
      p.likedBy.add(me);
      p.likeCount += 1;
    } else if (!liked && p.likedBy.has(me)) {
      p.likedBy.delete(me);
      p.likeCount -= 1;
    }
    return { status: 200, body: { liked, like_count: p.likeCount } };
  });

  const commentView = (c: { id: string; author: string; text: Text; createdAt: string }, lang: Lang) =>
    ({ id: c.id, author: userLite(c.author, lang), text: t(c.text, lang), created_at: c.createdAt });

  route('GET', '/posts/:id/comments', ({ params: [id], lang }) => {
    post(id);
    const items = s.comments.filter((c) => c.postId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return { status: 200, body: { items: items.map((c) => commentView(c, lang)) } };
  });

  route('POST', '/posts/:id/comments', ({ me, params: [id], body, lang }) => {
    post(id);
    const text = requireText(body);
    const c = { id: `k${String(s.next.comment++).padStart(3, '0')}`, postId: id, author: me, text, createdAt: now() };
    s.comments.push(c);
    return { status: 201, body: commentView(c, lang) };
  });

  const stall = (id: string) =>
    [...s.items.values()].filter((i) => i.seller === id).sort((a, b) => b.listedAt.localeCompare(a.listedAt) || a.id.localeCompare(b.id));

  route('GET', '/users/:id', ({ me, params: [id], lang }) => ({
    status: 200,
    body: { ...userFull(id, me, lang), stall: stall(id).map((i) => itemLite(i.id, lang)) },
  }));

  route('GET', '/users/:id/works', ({ params: [id], query, lang }) => {
    user(id);
    const works = s.works.filter((w) => w.userId === id);
    return { status: 200, body: page(works, query.get('cursor'), WORKS_PAGE, (w) => ({ id: w.id, image: img(w.image), title: t(w.title, lang) })) };
  });

  route('POST', '/users/:id/follow', ({ me, params: [id], body, lang }) => {
    user(id);
    const follow = requireBool(body, 'follow');
    if (id === me) throw invalid();
    if (follow) s.follows.add(`${me}>${id}`);
    else s.follows.delete(`${me}>${id}`);
    const u = userFull(id, me, lang);
    return { status: 200, body: { followed_by_me: u.followed_by_me, follows_me: u.follows_me, followers: u.followers } };
  });

  const conversation = (id: string, me: string) => {
    const c = s.conversations.get(id);
    if (!c || !c.members.includes(me)) throw notFound();
    return c;
  };

  route('GET', '/conversations', ({ me, lang }) => {
    const items = [...s.conversations.values()]
      .filter((c) => c.members.includes(me) && c.messages.length > 0)
      .map((c) => ({ c, last: c.messages[c.messages.length - 1] }))
      .sort((a, b) => b.last.sentAt.localeCompare(a.last.sentAt) || b.c.id.localeCompare(a.c.id))
      .map(({ c, last }) => ({
        id: c.id,
        peer: userLite(c.members.find((m) => m !== me)!, lang),
        last_message: messageView(last, lang),
        unread: unread(c, me),
      }));
    return { status: 200, body: { items } };
  });

  route('GET', '/conversations/:id/messages', ({ me, params: [id], query, lang }) => {
    const c = conversation(id, me);
    const after = query.get('after');
    let from = 0;
    if (after) {
      const at = c.messages.findIndex((m) => m.id === after);
      if (at < 0) throw invalid();
      from = at + 1;
    }
    // Whoever reads the conversation, the first time or by polling, has now seen all of it.
    c.readCount[me] = c.messages.length;
    return { status: 200, body: { items: c.messages.slice(from).map((m) => messageView(m, lang)) } };
  });

  route('POST', '/conversations/:id/messages', ({ me, params: [id], body, lang }) => {
    const c = conversation(id, me);
    const text = requireText(body);
    const m = { id: `m${String(s.next.message++).padStart(3, '0')}`, from: me, text, sentAt: now() };
    c.messages.push(m);
    c.readCount[me] = c.messages.length;
    return { status: 201, body: messageView(m, lang) };
  });

  route('GET', '/items', ({ query, lang }) => {
    const topic = query.get('topic') || null;
    if (topic !== null && !s.topics.includes(topic)) throw invalid();
    const maxPriceRaw = query.get('max_price') || null;
    if (maxPriceRaw !== null && !/^\d+$/.test(maxPriceRaw)) throw invalid();
    const maxPrice = maxPriceRaw === null ? null : Number(maxPriceRaw);
    const inStockRaw = query.get('in_stock') || null;
    if (inStockRaw !== null && inStockRaw !== 'true' && inStockRaw !== 'false') throw invalid();
    const items = [...s.items.values()]
      .filter((i) => (topic === null || i.topic === topic) && (maxPrice === null || i.price <= maxPrice) && (inStockRaw !== 'true' || i.stock > 0))
      .sort((a, b) => b.listedAt.localeCompare(a.listedAt) || a.id.localeCompare(b.id));
    return { status: 200, body: page(items, query.get('cursor'), ITEMS_PAGE, (i) => itemFull(i.id, lang)) };
  });

  const item = (id: string) => {
    const i = s.items.get(id);
    if (!i) throw notFound();
    return i;
  };

  route('GET', '/items/:id', ({ params: [id], lang }) => {
    item(id);
    return { status: 200, body: itemFull(id, lang) };
  });

  route('GET', '/cart', ({ me, lang }) => ({ status: 200, body: cartView(me, lang) }));

  const outOfStock = (itemId: string) =>
    new ApiError(409, 'out_of_stock', {
      text: { zh: `「${t(item(itemId).title, 'zh')}」库存不足`, en: `Not enough of "${t(item(itemId).title, 'en')}" in stock.` },
      extra: { item_id: itemId },
    });

  route('PUT', '/cart/items/:id', ({ me, params: [id], body, lang }) => {
    const i = item(id);
    if (!isObject(body) || !Number.isInteger(body.quantity) || (body.quantity as number) < 0) throw invalid();
    const quantity = body.quantity as number;
    if (quantity > i.stock) throw outOfStock(id);
    const cart = cartOf(me);
    const line = cart.lines.find((l) => l.itemId === id);
    if (quantity === 0) cart.lines = cart.lines.filter((l) => l.itemId !== id);
    else if (line) line.quantity = quantity;
    else cart.lines.push({ itemId: id, quantity });
    settleCoupons(cart);
    return { status: 200, body: cartView(me, lang) };
  });

  route('DELETE', '/cart/items/:id', ({ me, params: [id], lang }) => {
    item(id);
    const cart = cartOf(me);
    cart.lines = cart.lines.filter((l) => l.itemId !== id);
    settleCoupons(cart);
    return { status: 200, body: cartView(me, lang) };
  });

  const couponCode = (raw: unknown) => {
    const code = String(raw ?? '').trim().toUpperCase();
    if (!s.coupons.has(code)) throw new ApiError(404, 'unknown_coupon');
    return code;
  };

  route('POST', '/cart/coupons', ({ me, body, lang }) => {
    if (!isObject(body) || typeof body.code !== 'string') throw invalid();
    const code = couponCode(body.code);
    const cart = cartOf(me);
    if (!cart.coupons.includes(code)) {
      if (cart.coupons.length >= MAX_COUPONS) throw new ApiError(409, 'coupon_limit');
      if (subtotal(cart) < s.coupons.get(code)!.threshold) throw new ApiError(422, 'coupon_threshold');
      cart.coupons.push(code);
    }
    return { status: 200, body: cartView(me, lang) };
  });

  route('DELETE', '/cart/coupons/:code', ({ me, params: [raw], lang }) => {
    const code = couponCode(raw);
    const cart = cartOf(me);
    cart.coupons = cart.coupons.filter((c) => c !== code);
    return { status: 200, body: cartView(me, lang) };
  });

  route('POST', '/orders', ({ me, body, key }) => {
    // An order sent again, its answer lost on the way: the same answer, and nothing ordered twice
    const taken = key && s.orders.find((o) => o.userId === me && o.key === key);
    if (taken) return { status: 201, body: { id: taken.id, total: taken.total } };
    if (!isObject(body) || !isObject(body.address) || !ADDRESS_FIELDS.every((f) => nonEmpty((body.address as Record<string, unknown>)[f]))) {
      throw invalid('address_incomplete');
    }
    if ('note' in body && body.note !== null && typeof body.note !== 'string') throw invalid();
    const cart = cartOf(me);
    if (cart.lines.length === 0) throw invalid('cart_empty');
    for (const l of cart.lines) if (l.quantity > s.items.get(l.itemId)!.stock) throw outOfStock(l.itemId);
    const { total } = cartView(me, 'zh');
    for (const l of cart.lines) s.items.get(l.itemId)!.stock -= l.quantity;
    const id = `o${s.next.order++}`;
    s.orders.push({ id, userId: me, total, key });
    cart.lines = [];
    cart.coupons = [];
    return { status: 201, body: { id, total } };
  });

  route('GET', '/prompts', ({ lang }) => {
    const { rate_us, promo } = s.prompts;
    return { status: 200, body: { rate_us, promo: promo ? { id: promo.id, title: t(promo.title, lang), image: img(promo.image) } : null } };
  });

  // ---- dispatch -------------------------------------------------------------------------------

  const serveImage = (file: string, res: ServerResponse, lang: Lang) => {
    const type = IMAGE_TYPES[extname(file).toLowerCase()];
    let ok = false;
    if (type && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file)) {
      try {
        ok = statSync(join(imagesDir, file)).isFile();
      } catch {
        ok = false;
      }
    }
    if (!ok) return sendError(res, new ApiError(404, 'not_found'), lang);
    res.writeHead(200, { 'content-type': type });
    createReadStream(join(imagesDir, file)).pipe(res);
  };

  const sendJson = (res: ServerResponse, status: number, body?: unknown) => {
    if (body === undefined) {
      res.writeHead(status);
      res.end();
      return;
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  const sendError = (res: ServerResponse, e: ApiError, lang: Lang) =>
    sendJson(res, e.status, { error: e.code, message: e.text ? t(e.text, lang) : message(e.reason, lang), ...e.extra });

  const readBody = async (req: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8').trim();
    if (raw === '') return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw new ApiError(400, 'bad_request');
    }
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://pond.local');
    const method = req.method ?? 'GET';
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    const lang: Lang = req.headers['x-app-language'] === 'en' ? 'en' : 'zh';
    try {
      if (method === 'GET' && path.startsWith('/images/')) return serveImage(decodeURIComponent(path.slice('/images/'.length)), res, lang);
      const open = path.startsWith('/auth/') || path.startsWith('/debug/');
      let me = '';
      if (!open) {
        const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? '';
        const userId = /^pond-(u\d+)$/.exec(token)?.[1];
        if (!userId || !s.accounts.has(userId)) throw new ApiError(401, 'unauthorized');
        me = userId;
      }
      for (const [m, re, handler] of routes) {
        if (m !== method) continue;
        const match = re.exec(path);
        if (!match) continue;
        const body = method === 'POST' || method === 'PUT' ? await readBody(req) : {};
        const params = match.slice(1).map((p) => decodeURIComponent(p));
        const key = req.headers['idempotency-key'];
        const answer = handler({ method, path, query: url.searchParams, params, body, lang, me, key: typeof key === 'string' ? key : null }) ?? { status: 204 };
        return sendJson(res, answer.status, answer.body);
      }
      throw notFound();
    } catch (e) {
      if (e instanceof ApiError) return sendError(res, e, lang);
      console.error(e);
      return sendJson(res, 500, { error: 'internal', message: lang === 'en' ? 'Something went wrong.' : '出错了' });
    }
  };

  return createServer((req, res) => {
    const started = Date.now();
    if (options.log) res.on('finish', () => console.log(`${req.method} ${req.url} ${res.statusCode} ${Date.now() - started}ms`));
    void handle(req, res);
  });
}
