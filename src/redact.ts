// Redaction (A§7.3): what turtle takes out of an exchange or the App's log before a matcher reads
// it or the evidence keeps it. A sensitive name is one tunnel redacts, or one that is a word that
// names a secret, its separators aside, or that ends in one, in any case: x-auth-token,
// sessionToken, access_token, or in one and then id: sessionId. A header or a JSON key by such a
// name loses its value; so does such a
// name in free text, and any Bearer token, and anything shaped like a JWT. It takes out too much
// rather than too little: a value lost costs a look at the App, a token kept costs a login. Not a
// name a word is merely inside of, though: author, authorId and tokens_left are things a
// case asserts on, and a matcher that read [REDACTED] there would pass, or fail, for nothing.

export const REDACTED = '[REDACTED]'

/** The words that make a name sensitive: one that is a word, or ends in one */
const WORDS = [
  'authorization',
  'cookie',
  'token',
  'auth',
  'secret',
  'session',
  'password',
  'passwd',
  'api-key',
  'apikey',
  'api_key',
  'signature',
  'credential',
  'credentials',
]

/** A Bearer token, the word kept */
const BEARER = /\b(bearer\s+)[^\s"',;]+/gi

/** Base64url JSON, a dot and more: a JWT, its signature too when it has one */
const JWT = /eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g

/** "name": "value", or a number, true, false or null: the key read whole, to be judged, and the
 *  value after it. A value that opens an object or a list is left to the keys in it. Linear: from
 *  a quote, the key runs to the next one or the end of the line, and no run after it backtracks */
const KEYED = /"([^"\\\n]*)"(\s*:\s*)(?:"(?:[^"\\\n]|\\.)*"|[^\s,}\]"{[]+)/g

/** The Bearer tokens and the JWTs taken out, and nothing else */
const tokens = (text: string) => text.replace(BEARER, `$1${REDACTED}`).replace(JWT, REDACTED)

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export interface Redaction {
  /** The values of the sensitive ones as [REDACTED], and any other value as text */
  headers(headers: Record<string, string>): Record<string, string>
  /** A copy with the value of each sensitive key as "[REDACTED]", at any depth, and every other
   *  string as text */
  json(value: unknown): unknown
  /** Free text with its tokens taken out, and the value after a sensitive name's colon, equals
   *  sign or JSON key */
  text(text: string): string
  /** A path, or a URL: its tokens taken out, and after its ?, the query as text. A name and a
   *  colon in a path is a route, /users/auth:verify say, and stays */
  url(url: string): string
  /** As its encoding has it: JSON as json(), text as text(), base64 as it is */
  body(body: unknown, encoding: string | null): unknown
}

/** Redaction by turtle's words and the names given: tunnel's redact_headers */
export function redaction(names: Iterable<string> = []): Redaction {
  const given = new Set([...names].map((name) => name.toLowerCase()))
  const sensitive = (name: string) => {
    const lower = name.toLowerCase()
    return (
      given.has(lower) ||
      WORDS.includes(lower.replace(/[-_.]/g, '')) ||
      WORDS.some((word) => lower.endsWith(word)) ||
      // An id of a secret is a secret too: sessionId, session_id, token_ids
      WORDS.some((word) => lower.replace(/_?ids?$/, '').endsWith(word))
    )
  }
  // In text, a name that ends in a word, or one given, from where the name starts: matched from
  // inside one, a long run of letters, a base64 string's say, would be read again for each letter
  // in it. The run before the word gives one letter at a time, and nothing unbounded follows the
  // word, so a run is read once
  const ending = String.raw`[\w.-]*?(?:${WORDS.map(escape).join('|')})(?:_?ids?)?`
  const name = String.raw`(?<![\w.-])(?:${[ending, ...[...given].map(escape)].join('|')})`
  // name=value, up to what ends a query parameter, a cookie or an item of a list
  const assigned = new RegExp(String.raw`(${name}\s*=\s*)[^\s&;,"']+`, 'gi')
  // name: value. In code, an object echoed into action.log say, where the name follows a brace, a
  // parenthesis or a comma, only to what ends the value, a quote's pair or the next comma, brace,
  // bracket or parenthesis, so that the rest of the object stays. Anywhere else, a header in a line
  // of the App's log say, to the end of the line. One pass, so that a value redacted once is not
  // read again as a name
  const labelled = new RegExp(
    String.raw`([{(,]\s*${name}\s*:[ \t]*)(?:'[^'\r\n]*'|"[^"\r\n]*"|[^,})\r\n\]]*)` +
      String.raw`|(${name}\s*:[ \t]*)[^\r\n]*`,
    'gi',
  )

  const text = (value: string) =>
    tokens(
      value.replace(KEYED, (match, key: string, colon: string) =>
        sensitive(key) ? `"${key}"${colon}"${REDACTED}"` : match,
      ),
    )
      .replace(assigned, `$1${REDACTED}`)
      .replace(
        labelled,
        (_, code: string | undefined, line: string | undefined) => `${code ?? line}${REDACTED}`,
      )

  const json = (value: unknown): unknown => {
    if (typeof value === 'string') return text(value)
    if (Array.isArray(value)) return value.map(json)
    if (typeof value !== 'object' || value === null) return value
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [key, sensitive(key) ? REDACTED : json(field)]),
    )
  }

  return {
    headers: (headers) =>
      Object.fromEntries(
        Object.entries(headers).map(([key, value]) => [
          key,
          sensitive(key) ? REDACTED : text(value),
        ]),
      ),
    json,
    text,
    url: (url) => {
      const at = url.indexOf('?')
      return at === -1 ? tokens(url) : `${tokens(url.slice(0, at))}?${text(url.slice(at + 1))}`
    },
    body: (body, encoding) => {
      if (encoding === 'json') return json(body)
      if (encoding === 'text' && typeof body === 'string') return text(body)
      return body
    },
  }
}
