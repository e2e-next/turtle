// The `message` of each error answer, in both languages. A key is an error code, or a more precise
// reason for `invalid`.
import type { Lang } from './state.ts';

const messages: Record<string, { zh: string; en: string }> = {
  bad_request: { zh: '请求的格式不对', en: "The request couldn't be read." },
  unauthorized: { zh: '请先登录', en: 'Please sign in first.' },
  not_found: { zh: '没有找到', en: 'Not found.' },
  unknown_phone: { zh: '这个手机号还没有注册', en: "This phone number isn't registered." },
  wrong_code: { zh: '验证码不对', en: "That code isn't right." },
  invalid: { zh: '内容不完整或格式不对', en: 'Something is missing or in the wrong format.' },
  name_empty: { zh: '名字不能为空', en: "Name can't be empty." },
  too_many_interests: { zh: '兴趣最多选 5 个', en: 'Pick at most 5 interests.' },
  text_empty: { zh: '内容不能为空', en: "Text can't be empty." },
  address_incomplete: { zh: '请把收货信息填完整', en: 'Please fill in the whole address.' },
  cart_empty: { zh: '购物车是空的', en: 'Your cart is empty.' },
  out_of_stock: { zh: '库存不足', en: 'Not enough in stock.' },
  coupon_threshold: { zh: '还没到这张券的使用门槛', en: "Your cart hasn't reached this coupon's minimum." },
  coupon_limit: { zh: '一单最多用两张券', en: 'You can use at most two coupons on an order.' },
  unknown_coupon: { zh: '没有这张券', en: "There's no such coupon." },
};

export function message(key: string, lang: Lang): string {
  return (messages[key] ?? messages.invalid)[lang];
}
