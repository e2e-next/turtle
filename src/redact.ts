// Redaction (A§7.3): what turtle takes out of an exchange or the App's log before a matcher reads
// it or the evidence keeps it. A sensitive name is one tunnel redacts, or one whose words name a
// secret, in any case, a plural as its singular: a strong word anywhere in it, passwordConfirm,
// secret_key, cookies; a weak word last, an id aside, access_token, sessionId, or before key, code
// or hash, session_key, auth_code. A header or a JSON key by such a name loses its value; so does
// such a name in free text, and any Bearer token, and anything shaped like a JWT. It takes out too
// much rather than too little: a value lost costs a look at the App, a token kept costs a login.
// Not a name a word is merely inside of, or a weak word goes on from, though: author, authorId,
// tokens_left and x-auth-user are things a case asserts on, and a matcher that read [REDACTED]
// there would pass, or fail, for nothing.

export const REDACTED = '[REDACTED]'

/** The words that make a name sensitive wherever they are in it */
const STRONG = ['password', 'passwd', 'secret', 'credential', 'cookie']

/** The words that make a name sensitive where it ends, or before key, code or hash: one that goes
 *  on to another word says something else of it, x-auth-user, tokens_left */
const WEAK = ['authorization', 'token', 'auth', 'session', 'signature', 'api key', 'apikey']

/** One of the words, plural or not */
const oneOf = (words: string[]) => `(?:${words.join('|')})s?`

/** The rules, on a name's words a space apart: a strong word anywhere; a weak one before key, code
 *  or hash; and a word of either kind where the name ends, an id aside, inside its last word too,
 *  since a name in one case, SESSIONID or csrftoken, is one word whose words cannot be told apart */
const RULES = [
  new RegExp(String.raw`\b${oneOf(STRONG)}\b`),
  new RegExp(String.raw`\b${oneOf(WEAK)} (?:key|code|hash)(?:e?s)?\b`),
  new RegExp(String.raw`${oneOf([...STRONG, ...WEAK])}(?: ?ids?)?$`),
]

/** A name's words in lower case, a space apart: split where its case turns, sessionId and APIKey,
 *  between letters and digits, and at anything else, _, - and dots */
const wordsOf = (name: string) =>
  (
    name
      .replace(/([a-z\d])(?=[A-Z])|([A-Z])(?=[A-Z][a-z])/g, '$1$2 ')
      .toLowerCase()
      .match(/[a-z]+|\d+/g) ?? []
  ).join(' ')

/** A Bearer token, the word kept */
const BEARER = /\b(bearer\s+)[^\s"',;]+/gi

/** Base64url JSON, a dot and more: a JWT, its signature too when it has one */
const JWT = /eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g

/** "name": "value", or a number, true, false or null: the key read whole, to be judged, and the
 *  value after it. A value that opens an object or a list is left to the keys in it. Linear: from
 *  a quote, the key runs to the next one or the end of the line, and no run after it backtracks */
const KEYED = /"([^"\\\n]*)"(\s*:\s*)(?:"(?:[^"\\\n]|\\.)*"|[^\s,}\]"{[]+)/g

/** A name before a colon or an equals sign, read whole, to be judged, from where it starts: matched
 *  from inside one, a long run of letters, a base64 string's say, would be read again for each
 *  letter in it */
const NAMED = /(?<![\w.-])([\w.-]+)\s*[:=]/g

/** The Bearer tokens and the JWTs taken out, and nothing else: what a sentence a person or an
 *  agent wrote keeps, where a word and a colon are no header (iter-2) */
export const tokens = (text: string): string =>
  text.replace(BEARER, `$1${REDACTED}`).replace(JWT, REDACTED)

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
    const words = wordsOf(name)
    return given.has(name.toLowerCase()) || RULES.some((rule) => rule.test(words))
  }

  const text = (value: string) => {
    const keyed = tokens(
      value.replace(KEYED, (match, key: string, colon: string) =>
        sensitive(key) ? `"${key}"${colon}"${REDACTED}"` : match,
      ),
    )
    // No pattern on the text sees a name's words: the names in it are judged first, and only the
    // sensitive ones looked for, as they are written
    const found = [...new Set([...keyed.matchAll(NAMED)].map(([, name]) => name!))].filter(
      sensitive,
    )
    if (found.length === 0) return keyed
    const name = String.raw`(?<![\w.-])(?:${found.map(escape).join('|')})`
    // name=value, up to what ends a query parameter, a cookie or an item of a list
    const assigned = new RegExp(String.raw`(${name}\s*=\s*)[^\s&;,"']+`, 'g')
    // name: value. In code, an object echoed into action.log say, where the name follows a brace, a
    // parenthesis or a comma, only to what ends the value, a quote's pair or the next comma, brace,
    // bracket or parenthesis, so that the rest of the object stays. In a string, the text of a
    // label in code say, from a quote that opens it, which no letter is before, to the quote that
    // closes it. Anywhere else, a header in a line of the App's log say, to the end of the line.
    // One pass, so that a value redacted once is not read again as a name
    const labelled = new RegExp(
      String.raw`([{(,]\s*${name}\s*:[ \t]*)(?:'[^'\r\n]*'|"[^"\r\n]*"|[^,})\r\n\]]*)` +
        String.raw`|((?<!\w)(['"])(?:(?!\3)[^\\\r\n]|\\.)*?${name}\s*:[ \t]*)(?:(?!\3)[^\\\r\n]|\\.)*` +
        String.raw`|(${name}\s*:[ \t]*)[^\r\n]*`,
      'g',
    )
    return keyed
      .replace(assigned, `$1${REDACTED}`)
      .replace(
        labelled,
        (_, code?: string, quoted?: string, _quote?: string, line?: string) =>
          `${code ?? quoted ?? line}${REDACTED}`,
      )
  }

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
