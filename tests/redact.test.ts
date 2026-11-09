// What turtle redacts before an exchange or the App's log reaches a matcher or the evidence: headers
// by name, JSON by key, free text by what a token looks like. Every token here is made up.
import assert from 'node:assert/strict'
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

test('every sensitive word counts, wherever it is in a name: authorization, cookie, token, auth, secret, session, password, passwd, api-key, apikey, api_key, signature, credential', () => {
  const names = [
    'Proxy-Authorization',
    'set-cookie',
    'appInstanceIdToken',
    'x-auth-user',
    'client_secret',
    'SESSIONID',
    'newPassword',
    'passwd',
    'x-api-key',
    'ApiKey',
    'api_key',
    'requestSignature',
    'credentials',
  ]
  const redact = redaction()

  for (const name of names) {
    assert.deepEqual(redact.headers({ [name]: 'made-up' }), { [name]: '[REDACTED]' }, name)
  }
  assert.deepEqual(redact.headers({ 'content-type': 'application/json' }), {
    'content-type': 'application/json',
  })
})

test('JSON: the value of a sensitive key goes, whatever it is, at any depth, in arrays too; a token in any other string goes as text does', () => {
  const body = {
    user: { id: 5, name: 'Ada', profile: { sessionId: 12, refresh: { token: { value: 'x' } } } },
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
      profile: { sessionId: '[REDACTED]', refresh: { token: '[REDACTED]' } },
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
