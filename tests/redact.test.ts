// What turtle redacts before an exchange or the App's log reaches a matcher or the evidence: headers
// by name, JSON by key, free text by what a token looks like. Every token here is made up.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { test } from 'node:test'
import { redaction } from '../src/redact.ts'

/** A made-up JWT: {"alg":"none"}, {"sub":"1234567890"}, and "signature" */
const JWT = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl'

test("headers: the ones tunnel redacts, and any whose name has a sensitive word in it, in any case, read [REDACTED]; a token in another one's value goes too", () => {
  const redact = redaction(['X-Signed-Id'])

  assert.deepEqual(
    redact.headers({
      authorization: 'Bearer made-up-token-1',
      'X-Goog-Firebase-Installations-Auth': 'made-up-fis-token',
      'x-signed-id': 'made-up-signed-id',
      Cookie: 'sid=made-up',
      'x-api-key': 'made-up-key',
      'x-app': '2.11.0',
      referer: `https://api.example.test/feed?id_token=${JWT}`,
    }),
    {
      authorization: '[REDACTED]',
      'X-Goog-Firebase-Installations-Auth': '[REDACTED]',
      'x-signed-id': '[REDACTED]',
      Cookie: '[REDACTED]',
      'x-api-key': '[REDACTED]',
      'x-app': '2.11.0',
      referer: 'https://api.example.test/feed?id_token=[REDACTED]',
    },
  )
})

test('a name is sensitive by its words, split at camelCase, _, - and dots, in any case and either number: a strong word anywhere in it; a weak one last, an id aside, or before key, code or hash; a name in one case, whose words cannot be told apart, by how it ends; and one tunnel redacts. As a header, a JSON key or a name in text. Not author, authorId, tokens_left: things to assert on', () => {
  const sensitive = [
    // A strong word, anywhere
    'passwordConfirm',
    'password_hash',
    'newPassword',
    'passwd',
    'password2',
    'secret_key',
    'secretAccessKey',
    'client_secret',
    'Cookie',
    'cookies',
    'set-cookie',
    'credential',
    'credentials',
    // A weak word last, an id aside
    'authorization',
    'Proxy-Authorization',
    'token',
    'tokens',
    'x-auth-token',
    'sessionToken',
    'access_token',
    'csrf-token',
    'appInstanceIdToken',
    'auth',
    'x-goog-firebase-installations-auth',
    'X-Goog-Firebase-Installations-Auth',
    'session',
    'apiKey',
    'ApiKey',
    'api_key',
    'x-api-key',
    'requestSignature',
    'session_id',
    'sessionId',
    'token_ids',
    // A weak word before key, code or hash
    'session_key',
    'auth_code',
    // In one case
    'SESSIONID',
    'csrftoken',
    // tunnel's
    'x-signed-id',
  ]
  const plain = [
    'author',
    'authorId',
    'tokens_left',
    'x-auth-user',
    'session_count',
    'sort_key',
    'cache_key',
    'passport',
    'keywords',
    'content-type',
    'x-app',
  ]
  const redact = redaction(['x-signed-id'])

  for (const name of sensitive) {
    assert.deepEqual(redact.headers({ [name]: 'made-up' }), { [name]: '[REDACTED]' }, name)
    assert.deepEqual(redact.json({ [name]: 'made-up' }), { [name]: '[REDACTED]' }, name)
    assert.equal(redact.text(`${name}: made-up`), `${name}: [REDACTED]`, name)
    assert.equal(redact.text(`${name}=made-up&tab=all`), `${name}=[REDACTED]&tab=all`, name)
    assert.equal(redact.text(`{"${name}": "made-up"}`), `{"${name}": "[REDACTED]"}`, name)
  }
  for (const name of plain) {
    const text = `${name}: kept ${name}=kept {"${name}": "kept"}`
    assert.deepEqual(redact.headers({ [name]: 'kept' }), { [name]: 'kept' }, name)
    assert.deepEqual(redact.json({ [name]: 'kept' }), { [name]: 'kept' }, name)
    assert.equal(redact.text(text), text, name)
  }
})

test('JSON: the value of a sensitive key goes, whatever it is, at any depth, in arrays too; a token in any other string goes as text does', () => {
  const body = {
    user: { id: 5, name: 'Ada', profile: { sessionToken: 12, refresh: { token: { value: 'x' } } } },
    items: [{ api_key: 'made-up', label: 'one' }, 'Bearer made-up-token-2'],
    appInstanceIdToken: JWT,
    note: `id ${JWT}`,
    count: 3,
    on: true,
    none: null,
  }

  assert.deepEqual(redaction().json(body), {
    user: {
      id: 5,
      name: 'Ada',
      profile: { sessionToken: '[REDACTED]', refresh: { token: '[REDACTED]' } },
    },
    items: [{ api_key: '[REDACTED]', label: 'one' }, 'Bearer [REDACTED]'],
    appInstanceIdToken: '[REDACTED]',
    note: 'id [REDACTED]',
    count: 3,
    on: true,
    none: null,
  })
  // A copy: the exchange it came from is left as it was
  assert.equal(body.appInstanceIdToken, JWT)
})

test("text: a Bearer token, a JWT, and the value after a sensitive name's colon, equals sign or JSON key", () => {
  const redact = redaction(['x-signed-id'])
  const log = [
    '11-10 00:11:24.182  5646  5700 D OkHttpClient: Authorization: Bearer made-up-token-3',
    '11-10 00:11:24.183  5646  5700 D OkHttpClient: x-goog-firebase-installations-auth: made-up',
    '11-10 00:11:24.184  5646  5700 D OkHttpClient: X-Signed-Id: made-up-id',
    '11-10 00:11:24.190  5646  5711 I Net: sent with bearer madeuptoken4 to the server',
    `11-10 00:11:24.191  5646  5711 D Net: id ${JWT} kept`,
    '11-10 00:11:24.192  5646  5711 D Net: GET https://api.example.test/feed?access_token=made-up&tab=all',
    '11-10 00:11:24.193  5646  5711 D Net: {"refresh_token":"made-up","user":"Ada","session":12345}',
    '11-10 00:11:24.194  5646  5711 D Net: login password=hunter2, user=ada',
    '11-10 00:11:30.015  5646  5911 D TrafficStats: tagSocket(192) with statsTag=0xffffffff',
    '',
  ].join('\n')

  assert.equal(
    redact.text(log),
    [
      '11-10 00:11:24.182  5646  5700 D OkHttpClient: Authorization: [REDACTED]',
      '11-10 00:11:24.183  5646  5700 D OkHttpClient: x-goog-firebase-installations-auth: [REDACTED]',
      '11-10 00:11:24.184  5646  5700 D OkHttpClient: X-Signed-Id: [REDACTED]',
      '11-10 00:11:24.190  5646  5711 I Net: sent with bearer [REDACTED] to the server',
      '11-10 00:11:24.191  5646  5711 D Net: id [REDACTED] kept',
      '11-10 00:11:24.192  5646  5711 D Net: GET https://api.example.test/feed?access_token=[REDACTED]&tab=all',
      '11-10 00:11:24.193  5646  5711 D Net: {"refresh_token":"[REDACTED]","user":"Ada","session":"[REDACTED]"}',
      '11-10 00:11:24.194  5646  5711 D Net: login password=[REDACTED], user=ada',
      '11-10 00:11:30.015  5646  5911 D TrafficStats: tagSocket(192) with statsTag=0xffffffff',
      '',
    ].join('\n'),
  )
  // Redacted once, redacted for good: running it again changes nothing
  assert.equal(redact.text(redact.text(log)), redact.text(log))
})

test('a body by its encoding: JSON by key, text as text, base64 as it is', () => {
  const redact = redaction()

  assert.deepEqual(redact.body({ token: 'made-up', tab: 'all' }, 'json'), {
    token: '[REDACTED]',
    tab: 'all',
  })
  assert.equal(
    redact.body('grant=x&client_secret=made-up', 'text'),
    'grant=x&client_secret=[REDACTED]',
  )
  assert.equal(redact.body('ZXlKaGJHY2lPaUo=', 'base64'), 'ZXlKaGJHY2lPaUo=')
  assert.equal(redact.body(null, null), null)
})

test('url(): a path keeps a name and a colon, which is a route, and loses a JWT or a Bearer token; the query after its ? goes by name, as text does', () => {
  const redact = redaction()

  assert.equal(redact.url('/v1/users/auth:verify'), '/v1/users/auth:verify')
  assert.equal(redact.url(`/v1/session/${JWT}/auth:verify`), '/v1/session/[REDACTED]/auth:verify')
  assert.equal(
    redact.url(`https://api.example.test/auth:verify?id_token=${JWT}&session=made-up&tab=all`),
    'https://api.example.test/auth:verify?id_token=[REDACTED]&session=[REDACTED]&tab=all',
  )
})

test('text() takes its time in the length of the text: ten lines of 50 KB with no quote in them, a body as OkHttp logs one, in well under a second', () => {
  // A sensitive word every so often, and nothing after it that a name ends in: what sent the
  // old patterns back over the rest of the line for each word
  const line = 'abcdefghijklmnopqrstuvwxyz0123456789auth'.repeat(1250)
  const text = Array.from({ length: 10 }, () => line).join('\n')
  const redact = redaction()
  const started = performance.now()

  assert.equal(redact.text(text), text)
  const took = performance.now() - started
  assert.ok(took < 200, `took ${Math.round(took)} ms`)
})

test('a name and a colon inside code loses its value alone, to the comma, brace or bracket that ends it, so that the rest of an object echoed into action.log stays: a logged line keeps going to its end', () => {
  const redact = redaction()
  assert.equal(
    redact.text("toHaveJson({ password: 'x', user: 'a' })"),
    "toHaveJson({ password: [REDACTED], user: 'a' })",
  )
  assert.equal(redact.text("fill({ token: 'a' }) ok"), 'fill({ token: [REDACTED] }) ok')
  // A logged header runs to the end of its line, a comma in the value included
  assert.equal(
    redact.text('D OkHttpClient: Authorization: Bearer made-up, and more'),
    'D OkHttpClient: Authorization: [REDACTED]',
  )
  assert.equal(redact.text('x-auth-token: a, b'), 'x-auth-token: [REDACTED]')
})

test("a name and a colon inside a string, the text of a label in echoed code or a matcher's message, loses its value to the string's closing quote, and the rest of the line stays; a quote after a letter, an apostrophe, opens no string", () => {
  const redact = redaction()

  assert.equal(
    redact.text("expect(screen.getByText('Password: at least 8 characters')).toBeVisible()"),
    "expect(screen.getByText('Password: [REDACTED]')).toBeVisible()",
  )
  assert.equal(
    redact.text(
      "getByText('Your password: it\\'s 8 or more').tap(): got \"Token: a b\" after 5 ms",
    ),
    'getByText(\'Your password: [REDACTED]\').tap(): got "Token: [REDACTED]" after 5 ms',
  )
  assert.equal(
    redact.text("D Login: user's password: it's made-up"),
    "D Login: user's password: [REDACTED]",
  )
})
