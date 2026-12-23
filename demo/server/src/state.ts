// Pond's in-memory state, built from seed/*.json. `loadState` reads the files again each time, so
// POST /debug/reset picks up edits to the seed without a restart.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Lang = 'zh' | 'en';
/** A seed text in both languages, or one string a person typed (the same in both). */
export type Text = { zh: string; en: string } | string;

export interface Notifications { likes: boolean; comments: boolean; messages: boolean; orders: boolean }

export interface UserRec {
  id: string;
  name: Text;
  handle: string;
  avatar: string;
  bio: Text;
  interests: string[];
  likes: number;
  /** Followers and followings outside the seed's users; the seed's own follows are in State.follows. */
  followersOutside: number;
  followingOutside: number;
}

export interface AccountRec {
  userId: string;
  phone: string;
  birthday: string | null;
  notifications: Notifications;
}

export interface WorkRec { id: string; userId: string; image: string; title: Text }

export interface PostRec {
  id: string;
  author: string;
  topic: string;
  text: Text;
  images: string[];
  likeCount: number;
  likedBy: Set<string>;
  createdAt: string;
  item: string | null;
}

export interface CommentRec { id: string; postId: string; author: string; text: Text; createdAt: string }

export interface ItemRec {
  id: string;
  title: Text;
  price: number;
  image: string;
  images: string[];
  description: Text;
  stock: number;
  topic: string;
  seller: string;
  listedAt: string;
}

export interface MessageRec { id: string; from: string; text: Text; sentAt: string }

export interface ConversationRec {
  id: string;
  members: [string, string];
  messages: MessageRec[];
  /** For each member, how many of the messages, from the first, they have read. */
  readCount: Record<string, number>;
}

export interface CartRec { lines: { itemId: string; quantity: number }[]; coupons: string[] }

export interface CouponRec { code: string; title: Text; threshold: number; amount: number }

export interface PromptsRec { rate_us: boolean; promo: { id: string; title: Text; image: string } | null }

export interface State {
  topics: string[];
  users: Map<string, UserRec>;
  /** `follower>followee` */
  follows: Set<string>;
  accounts: Map<string, AccountRec>;
  works: WorkRec[];
  posts: Map<string, PostRec>;
  comments: CommentRec[];
  items: Map<string, ItemRec>;
  conversations: Map<string, ConversationRec>;
  carts: Map<string, CartRec>;
  coupons: Map<string, CouponRec>;
  prompts: PromptsRec;
  /** `key`: the idempotency-key the order came with, null for none */
  orders: { id: string; userId: string; total: number; key: string | null }[];
  next: { comment: number; message: number; order: number };
}

const read = (dir: string, name: string): any => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));

export function loadState(seedDir: string): State {
  const topics = (read(seedDir, 'topics') as { id: string }[]).map((t) => t.id);

  const follows = new Set<string>();
  const seedUsers = read(seedDir, 'users') as any[];
  for (const u of seedUsers) for (const f of u.follows as string[]) follows.add(`${u.id}>${f}`);
  const users = new Map<string, UserRec>();
  for (const u of seedUsers) {
    const inside = (dir: 'in' | 'out') =>
      seedUsers.filter((o) => (dir === 'in' ? follows.has(`${o.id}>${u.id}`) : follows.has(`${u.id}>${o.id}`))).length;
    users.set(u.id, {
      id: u.id,
      name: u.name,
      handle: u.handle,
      avatar: u.avatar,
      bio: u.bio,
      interests: u.interests,
      likes: u.likes,
      followersOutside: u.followers - inside('in'),
      followingOutside: u.following - inside('out'),
    });
  }

  const accounts = new Map<string, AccountRec>();
  for (const a of read(seedDir, 'accounts')) {
    accounts.set(a.user_id, { userId: a.user_id, phone: a.phone, birthday: a.birthday, notifications: { ...a.settings.notifications } });
  }

  const works: WorkRec[] = read(seedDir, 'works').map((w: any) => ({ id: w.id, userId: w.user_id, image: w.image, title: w.title }));

  const posts = new Map<string, PostRec>();
  for (const p of read(seedDir, 'posts')) {
    posts.set(p.id, {
      id: p.id,
      author: p.author,
      topic: p.topic,
      text: p.text,
      images: p.images,
      likeCount: p.like_count,
      likedBy: new Set(p.liked_by),
      createdAt: p.created_at,
      item: p.item,
    });
  }

  const comments: CommentRec[] = read(seedDir, 'comments').map((c: any) => ({
    id: c.id, postId: c.post_id, author: c.author, text: c.text, createdAt: c.created_at,
  }));

  const items = new Map<string, ItemRec>();
  for (const i of read(seedDir, 'items')) {
    items.set(i.id, {
      id: i.id, title: i.title, price: i.price, image: i.image, images: i.images, description: i.description,
      stock: i.stock, topic: i.topic, seller: i.seller, listedAt: i.listed_at,
    });
  }

  let messageCount = 0;
  const conversations = new Map<string, ConversationRec>();
  for (const c of read(seedDir, 'conversations')) {
    const messages: MessageRec[] = c.messages.map((m: any) => ({ id: m.id, from: m.from, text: m.text, sentAt: m.sent_at }));
    messageCount += messages.length;
    const readCount: Record<string, number> = {};
    for (const member of c.members as string[]) {
      // The seed says how many of the peer's last messages a member has not read yet.
      let unread = c.unread[member] ?? 0;
      let upTo = messages.length;
      while (unread > 0 && upTo > 0) {
        upTo -= 1;
        if (messages[upTo].from !== member) unread -= 1;
      }
      readCount[member] = upTo;
    }
    conversations.set(c.id, { id: c.id, members: c.members, messages, readCount });
  }

  const carts = new Map<string, CartRec>();
  for (const [userId, cart] of Object.entries(read(seedDir, 'carts') as Record<string, any>)) {
    carts.set(userId, {
      lines: cart.lines.map((l: any) => ({ itemId: l.item_id, quantity: l.quantity })),
      coupons: [...cart.coupons],
    });
  }

  const coupons = new Map<string, CouponRec>();
  for (const c of read(seedDir, 'coupons')) coupons.set(c.code, c);

  return {
    topics,
    users,
    follows,
    accounts,
    works,
    posts,
    comments,
    items,
    conversations,
    carts,
    coupons,
    prompts: read(seedDir, 'prompts'),
    orders: [],
    next: { comment: comments.length + 1, message: messageCount + 1, order: 1001 },
  };
}
