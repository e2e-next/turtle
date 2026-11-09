// Redaction (A§7.3): what turtle takes out of an exchange or the App's log before a matcher reads
// it or the evidence keeps it. A sensitive name is one tunnel redacts, or one with a word in it that
// names a secret, in any case. A header or a JSON key by such a name loses its value; so does such
// a name in free text, and any Bearer token, and anything shaped like a JWT. It takes out too much
// rather than too little: a value lost costs a look at the App, a token kept costs a login.

export const REDACTED = '[REDACTED]'

/** The words that make a name sensitive, wherever they are in it */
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
]

/** A Bearer token, the word kept */
const BEARER = /\b(bearer\s+)[^\s"',;]+/gi

/** Base64url JSON, a dot and more: a JWT, its signature too when it has one */
const JWT = /eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g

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
  /** As its encoding has it: JSON as json(), text as text(), base64 as it is */
  body(body: unknown, encoding: string | null): unknown
}

/** Redaction by turtle's words and the names given: tunnel's redact_headers */
export function redaction(names: Iterable<string> = []): Redaction {
  const words = [...WORDS, ...names].map(escape).join('|')
  const sensitive = new RegExp(words, 'i')
  // A whole name, from where one starts: matched from inside one, a long run of letters, a base64
  // string's say, would be read again for each letter in it
  const name = String.raw`(?<![\w.-])[\w.-]*(?:${words})[\w.-]*`
  // "name": "value", or a number, true, false or null
  const keyed = new RegExp(
    String.raw`("[^"]*(?:${words})[^"]*"\s*:\s*)(?:"(?:[^"\\]|\\.)*"|[^\s,}\]]+)`,
    'gi',
  )
  // name=value, up to what ends a query parameter, a cookie or an item of a list
  const assigned = new RegExp(String.raw`(${name}\s*=\s*)[^\s&;,"']+`, 'gi')
  // name: value, to the end of the line, as a header is logged
  const labelled = new RegExp(String.raw`(${name}\s*:[ \t]*)[^\r\n]*`, 'gi')

  const text = (value: string) =>
    value
      .replace(keyed, `$1"${REDACTED}"`)
      .replace(BEARER, `$1${REDACTED}`)
      .replace(JWT, REDACTED)
      .replace(assigned, `$1${REDACTED}`)
      .replace(labelled, `$1${REDACTED}`)

  const json = (value: unknown): unknown => {
    if (typeof value === 'string') return text(value)
    if (Array.isArray(value)) return value.map(json)
    if (typeof value !== 'object' || value === null) return value
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [
        key,
        sensitive.test(key) ? REDACTED : json(field),
      ]),
    )
  }

  return {
    headers: (headers) =>
      Object.fromEntries(
        Object.entries(headers).map(([key, value]) => [
          key,
          sensitive.test(key) ? REDACTED : text(value),
        ]),
      ),
    json,
    text,
    body: (body, encoding) => {
      if (encoding === 'json') return json(body)
      if (encoding === 'text' && typeof body === 'string') return text(body)
      return body
    },
  }
}
