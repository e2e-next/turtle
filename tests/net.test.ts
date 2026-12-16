// net against a real tunnel, started in this process by tunnel-use's startTunnel(): what a case and
// a session do to its rules, and put back; what the case reads of its request log; the network
// matchers; the run's settings. Requests reach the tunnel through its proxy port, for hosts under
// .test, which never resolve: under replay, nothing leaves this machine.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, request as httpRequest } from 'node:http'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { after, test } from 'node:test'
import { setLogSink, startTunnel } from 'tunnel-use'
import { defineConfig } from '../src/config.ts'
import type { Adb } from '../src/engine/android.ts'
import { TurtleError } from '../src/errors.ts'
import { type Checked, createExpect, type Tier0Failure } from '../src/expect.ts'
import {
  type CaseNet,
  canonicalKey,
  type Exchange,
  type Rule,
  matchesPartly,
  NetRequests,
  openNet,
  prepareTunnel,
  restoreRules,
  tunnelFor,
  assertOwnTunnels,
  deviceTunnel,
  tunnelHealth,
} from '../src/net.ts'
import { proxyLaunch } from '../src/proxy.ts'
import setup from '../src/net-setup.ts'
import teardown from '../src/net-teardown.ts'
import { createSession } from '../src/session/state.ts'
import { FakeProxy } from './support/fake-proxy.ts'
import { fakeExec, simulator as fakeSimulator } from './support/fake-simulator.ts'
import { ownTunnelCa } from './support/tunnel-ca.ts'

setLogSink(() => {})
ownTunnelCa()
const tunnel = await startTunnel({ proxyHost: '127.0.0.1' })
after(() => tunnel.stop())
// A request no rule answers is a 404 then, where passthrough would go out to the real server
await tunnel.setConfig({ default_mode: 'replay' })
const { adminUrl } = tunnel

const HOST = 'api.example.test'
const LIST_TWO = `GET:${HOST}/list_two`
const ITEMS = `PUT:${HOST}/item/*`
const EVENTS = `POST:${HOST}/events`

/** A project directory: turtle.config.ts's, with these files in it */
function project(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'turtle-net-'))
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(root, name, '..'), { recursive: true })
    writeFileSync(join(root, name), content)
  }
  return root
}

const json = (value: unknown) => JSON.stringify(value)

/** A request from the App, through the proxy port, the tunnel's or `port`: its status. `body` goes
 *  as JSON, `text` as plain text */
function send(
  method: string,
  path: string,
  {
    body,
    text,
    headers = {},
    port = tunnel.proxyPort,
  }: { body?: unknown; text?: string; headers?: Record<string, string>; port?: number } = {},
): Promise<number> {
  const payload = body === undefined ? text : json(body)
  const type = body === undefined ? 'text/plain' : 'application/json'
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method,
        path: `http://${HOST}${path}`,
        headers: {
          host: HOST,
          ...(payload !== undefined && { 'content-type': type }),
          ...headers,
        },
        agent: false,
      },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      },
    )
    req.on('error', reject)
    req.end(payload)
  })
}

/** The rules on the tunnel, by key */
async function rules(): Promise<Record<string, Record<string, unknown>>> {
  return Object.fromEntries((await tunnel.listRules()).map((rule) => [rule.key, { ...rule }]))
}

/** A case's net on the tunnel, in a project with these files, its scenario applied when it has one */
async function caseNet(files: Record<string, string> = {}, network: string | null = null) {
  const root = project(files)
  const net = await openNet({ adminUrl }, network, {
    id: 'DEMO-001',
    root,
    device: 'Pixel_8_API_35',
  })
  assert.ok(net)
  return net
}

/** Rules for the requests the matchers read: the list answers 200, items and events too */
async function seeded(): Promise<CaseNet> {
  const scenario = {
    mocks: [
      { key: LIST_TWO, mode: 'json', json_response: { tabs: [] } },
      { key: ITEMS, mode: 'json', json_response: {} },
      { key: EVENTS, mode: 'json', json_response: {} },
    ],
  }
  return caseNet({ 'scenarios/seed.json': json(scenario) }, 'scenarios/seed.json')
}

/** A failure with this code, and with data that holds these fields, for assert.rejects */
function failsWith(code: string, data?: Record<string, unknown>) {
  return (error: unknown) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, code)
    if (data !== undefined) {
      const actual = error.data as Record<string, unknown>
      for (const [key, value] of Object.entries(data)) assert.deepEqual(actual[key], value, key)
    }
    return true
  }
}

/** An admin URL nothing answers on: a port that was free a moment ago */
async function closedUrl(): Promise<string> {
  const server = createServer().listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const { port } = server.address() as { port: number }
  await new Promise((resolve) => server.close(resolve))
  return `http://127.0.0.1:${port}`
}

test('apply reads json_file and script_file against the scenario file, and sends their content', async () => {
  const scenario = {
    mocks: [
      { key: LIST_TWO, mode: 'json', json_file: 'list-two.json' },
      { key: `GET:${HOST}/echo`, mode: 'script', script_file: 'echo.js' },
    ],
  }
  const net = await caseNet(
    {
      'scenarios/list-two.scenario.json': json(scenario),
      'scenarios/list-two.json': json({ count: 7 }),
      'scenarios/echo.js': 'function handler(ctx) { return { page: ctx.query.page } }',
    },
    'scenarios/list-two.scenario.json',
  )

  const now = await rules()
  assert.deepEqual(now[LIST_TWO]?.json_response, { count: 7 })
  assert.match(String(now[`GET:${HOST}/echo`]?.script), /function handler/)
  assert.deepEqual(Object.keys(net.touched).sort(), [`GET:${HOST}/echo`, LIST_TWO])
  const answer = await tunnel.check('GET', `http://${HOST}/echo?page=2`)
  assert.deepEqual(JSON.parse(answer.body.toString()), { page: '2' })

  await net.restore()
  assert.deepEqual(await rules(), {})
})

test("apply clears the scripts' state, as tunnel asks of each case: a stateful script starts over", async () => {
  const counter =
    'function handler(ctx) { ctx.state.n = (ctx.state.n ?? 0) + 1; return { n: ctx.state.n } }'
  const files = {
    'counter.json': json({
      mocks: [{ key: `GET:${HOST}/count`, mode: 'script', script_file: 'counter.js' }],
    }),
    'counter.js': counter,
  }
  const net = await caseNet(files, 'counter.json')
  const count = async () =>
    JSON.parse((await tunnel.check('GET', `http://${HOST}/count`)).body.toString()).n

  assert.deepEqual([await count(), await count()], [1, 2])
  await net.apply('counter.json')
  assert.equal(await count(), 1)

  await net.restore()
})

test("a case without a scenario starts with tunnel's state cleared as well: a script's state and a sequence replay's place, which the case before left, start over", async (t) => {
  const counter =
    'function handler(ctx) { ctx.state.n = (ctx.state.n ?? 0) + 1; return { n: ctx.state.n } }'
  // A rule of the person's, or a session's, which the case before called
  const key = `GET:${HOST}/left-over`
  await tunnel.applyScenario({ mocks: [{ key, mode: 'script', script: counter }] })
  t.after(() => restoreRules(adminUrl, { [key]: null }))
  const count = async () =>
    JSON.parse((await tunnel.check('GET', `http://${HOST}/left-over`)).body.toString()).n
  assert.deepEqual([await count(), await count()], [1, 2])

  const net = await caseNet()
  assert.equal(await count(), 1)

  await net.restore()
})

test('a scenario that clears every rule, or sets the run’s mode or session, is USAGE, and changes nothing', async () => {
  for (const scenario of [
    { replace: true, mocks: [{ key: LIST_TWO, mode: 'json' }] },
    { config: { default_mode: 'passthrough' }, mocks: [{ key: LIST_TWO, mode: 'json' }] },
  ]) {
    await assert.rejects(caseNet({ 's.json': json(scenario) }, 's.json'), failsWith('USAGE'))
  }
  // As tunnel export writes one: replace false is no replace
  const net = await caseNet({ 's.json': json({ replace: false, mocks: [] }) }, 's.json')
  await net.restore()
  assert.deepEqual(await rules(), {})
})

test('a scenario tunnel refuses is USAGE with what tunnel said, and nothing of it is applied', async () => {
  // json is no field of a rule: json_response is
  const scenario = { mocks: [{ key: LIST_TWO, mode: 'json', json: { code: 500 } }] }

  await assert.rejects(
    caseNet({ 's.json': json(scenario) }, 's.json'),
    (error: unknown) =>
      failsWith('USAGE')(error) &&
      /mocks\.0\.json: Extra inputs are not permitted/.test(String(error)),
  )
  assert.deepEqual(await rules(), {})
})

test('restore gives a key the case applied over a rule that rule back, whole, and takes away one that had none', async () => {
  await tunnel.setRule({
    key: LIST_TWO,
    mode: 'json',
    json_response: { mine: true },
    response_delay: 0.5,
  })
  await tunnel.setRule({ key: `GET:${HOST}/other`, mode: 'json', json_response: { other: true } })
  const before = await rules()
  const scenario = {
    mocks: [
      { key: LIST_TWO, mode: 'json', json_response: { scenario: true } },
      { key: ITEMS, mode: 'json', json_response: {} },
    ],
  }
  const net = await caseNet({ 's.json': json(scenario) }, 's.json')

  const during = await rules()
  assert.deepEqual(during[LIST_TWO]?.json_response, { scenario: true })
  assert.ok(during[ITEMS])
  assert.deepEqual(net.touched[LIST_TWO], before[LIST_TWO])
  assert.equal(net.touched[ITEMS], null)

  await net.restore()
  assert.deepEqual(await rules(), before)
  await restoreRules(adminUrl, { [LIST_TWO]: null, [`GET:${HOST}/other`]: null })
})

test('restoreRules takes the rules as a session kept them: a key already gone stays gone', async () => {
  await tunnel.setRule({ key: LIST_TWO, mode: 'json', json_response: { session: true } })

  await restoreRules(adminUrl, { [LIST_TWO]: null, [ITEMS]: null })

  assert.deepEqual(await rules(), {})
})

test('a case on top of a rule set by the session leaves it as the session set it', async () => {
  const files = {
    's.json': json({ mocks: [{ key: LIST_TWO, mode: 'json', json_response: { n: 7 } }] }),
  }
  const session = await caseNet(files, 's.json')
  const set = await rules()

  const run = await caseNet(files, 's.json')
  await run.restore()

  assert.deepEqual(await rules(), set)
  await session.restore()
  assert.deepEqual(await rules(), {})
})

test('openNet: without a tunnel or a scenario there is no net; a scenario without a tunnel is CONFIG_INVALID', async () => {
  assert.equal(
    await openNet(false, null, { id: 'DEMO-001', root: project(), device: 'Pixel_8_API_35' }),
    undefined,
  )
  await assert.rejects(
    openNet(false, 'scenarios/list-two.json', {
      id: 'DEMO-001',
      root: project(),
      device: 'Pixel_8_API_35',
    }),
    (error: unknown) =>
      failsWith('CONFIG_INVALID')(error) &&
      /DEMO-001\.md/.test(String(error)) &&
      /scenarios\/list-two\.json/.test(String(error)),
  )

  const net = await caseNet()
  assert.equal(net.adminUrl, adminUrl)
  assert.deepEqual(net.touched, {})
  await net.restore()
})

test('a tunnel that does not answer is TUNNEL_UNREACHABLE, naming where turtle looked', async () => {
  const nowhere = await closedUrl()

  await assert.rejects(
    openNet({ adminUrl: nowhere }, null, {
      id: 'DEMO-001',
      root: project(),
      device: 'Pixel_8_API_35',
    }),
    failsWith('TUNNEL_UNREACHABLE', { adminUrl: nowhere }),
  )
  await assert.rejects(prepareTunnel({ adminUrl: nowhere }), failsWith('TUNNEL_UNREACHABLE'))
})

/** A server that answers every request with this status and body: something other than tunnel's
 *  admin port, at an adminUrl */
async function answering(status: number, body: string): Promise<string> {
  const server = createHttpServer((_request, response) => response.writeHead(status).end(body))
  server.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  after(() => server.close())
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** TUNNEL_UNREACHABLE at this adminUrl, with a hint that says what an adminUrl looks like */
function notTunnelAt(url: string) {
  return (error: unknown) =>
    failsWith('TUNNEL_UNREACHABLE', { adminUrl: url })(error) &&
    /adminUrl/.test(String((error as TurtleError).hint)) &&
    /http:\/\/127\.0\.0\.1:8000/.test(String((error as TurtleError).hint))
}

test("the run's setup checks that tunnel's admin port answers at adminUrl: whatever else answers is TUNNEL_UNREACHABLE, and nothing is set", async () => {
  await tunnel.setConfig({ default_mode: 'passthrough', session: 'default' })

  for (const url of [
    // The base of tunnel's README, whose /__admin__ turtle adds itself
    `${adminUrl}/__admin__`,
    `http://127.0.0.1:${tunnel.proxyPort}`,
    await answering(200, '<!DOCTYPE html><title>a panel</title>'),
    await answering(200, json({ status: 'up' })),
  ]) {
    await assert.rejects(prepareTunnel({ adminUrl: url }), notTunnelAt(url), url)
  }

  assert.equal((await tunnel.getConfig()).default_mode, 'passthrough')
  await tunnel.setConfig({ default_mode: 'replay' })
})

test('a 404 is nothing only for a seq gone from the log and a rule deleted already: anywhere else adminUrl is not the admin port', async () => {
  const url = `${adminUrl}/__admin__`

  await assert.rejects(
    openNet({ adminUrl: url }, null, { id: 'DEMO-001', root: project(), device: 'Pixel_8_API_35' }),
    notTunnelAt(url),
  )
  const net = await caseNet()
  assert.equal(await net.request(10_000_000).read(), null)
  await restoreRules(adminUrl, { [LIST_TWO]: null })
  await net.restore()
})

test("defineConfig takes adminUrl as tunnel's README writes it, or with a / at its end: the run's setup reaches the tunnel all the same", async () => {
  const project = { name: 'android-emu', bundleId: 'com.example.app' }
  for (const written of [`${adminUrl}/`, `${adminUrl}/__admin__`, `${adminUrl}/__admin__/`]) {
    await tunnel.setConfig({ default_mode: 'passthrough' })
    const config = defineConfig({
      net: { adminUrl: written, session: 'recorded' },
      projects: [{ ...project, platform: 'android', device: { type: 'emulator' } }],
    })

    await setup(config as Parameters<typeof setup>[0])

    assert.equal((await tunnel.getConfig()).default_mode, 'replay', written)
  }
  await tunnel.setConfig({ session: 'default' })
})

test("the run's setup sets replay and the session turtle.config.ts names, and with no tunnel does nothing", async () => {
  await tunnel.setConfig({ default_mode: 'passthrough', session: 'default' })

  await setup({ metadata: { turtle: { net: { adminUrl, session: 'recorded' } } } })

  const settings = await tunnel.getConfig()
  assert.deepEqual([settings.default_mode, settings.session], ['replay', 'recorded'])

  await tunnel.setConfig({ default_mode: 'passthrough' })
  await setup({ metadata: { turtle: { net: { adminUrl } } } })
  assert.deepEqual(
    [(await tunnel.getConfig()).default_mode, (await tunnel.getConfig()).session],
    ['replay', 'recorded'],
  )

  await tunnel.setConfig({ default_mode: 'passthrough' })
  await setup({ metadata: { turtle: { net: false } } })
  assert.equal((await tunnel.getConfig()).default_mode, 'passthrough')

  await tunnel.setConfig({ default_mode: 'replay', session: 'default' })
  await assert.rejects(
    setup({ metadata: { turtle: { net: { adminUrl: await closedUrl() } } } }),
    failsWith('TUNNEL_UNREACHABLE'),
  )
})

test('tunnelFor: a device net.devices names goes through its own tunnel, any other through adminUrl', () => {
  const net = { adminUrl, devices: { Pixel_8_API_35_2: 'http://127.0.0.1:8002' } }

  assert.equal(tunnelFor(net, 'Pixel_8_API_35_2'), 'http://127.0.0.1:8002')
  assert.equal(tunnelFor(net, 'Pixel_8_API_35'), adminUrl)
  assert.equal(tunnelFor({ adminUrl }, 'Pixel_8_API_35_2'), adminUrl)
})

/** One call of a tunnel's admin API at this URL, and its JSON */
async function adminOf(url: string, method: string, path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${url}/__admin__${path}`, {
    method,
    ...(body !== undefined && {
      headers: { 'content-type': 'application/json' },
      body: json(body),
    }),
  })
  return response.json()
}

/** The names of the instances adminUrl's tunnel has opened */
async function instances(): Promise<string[]> {
  const { instances: listed } = await adminOf(adminUrl, 'GET', '/instances')
  return (listed as { name: string }[]).map(({ name }) => name)
}

test("a case's net on an Android device is on the instance adminUrl's tunnel opens for it: two devices each have their own, and neither has the other's rules, state or requests (per-device-tunnel)", async () => {
  const scenario = { mocks: [{ key: LIST_TWO, mode: 'json', json_response: { tabs: [] } }] }
  const root = project({ 'scenarios/seed.json': json(scenario) })
  const open = (device: string, network: string | null) =>
    openNet({ adminUrl }, network, { id: 'DEMO-001', root, device, platform: 'android' })

  const one = await open('emulator-5554', 'scenarios/seed.json')
  const two = await open('emulator-5556', null)

  assert.ok(one && two)
  assert.equal(new Set([adminUrl, one.adminUrl, two.adminUrl]).size, 3)
  const keys = async (url: string) =>
    ((await adminOf(url, 'GET', '/mocks')).mocks as Rule[]).map(({ key }) => key)
  assert.deepEqual(await keys(one.adminUrl), [LIST_TWO])
  assert.deepEqual(await keys(two.adminUrl), [])
  assert.deepEqual(await rules(), {})
  // What comes through one's proxy port is in one's log alone
  const port = (await adminOf(one.adminUrl, 'GET', '/health')).proxy.port as number
  assert.equal(await send('GET', '/list_two', { port }), 200)
  assert.deepEqual(await one.wait(LIST_TWO, { timeout: 2_000 }), [1])
  assert.equal((await one.requests({ key: LIST_TWO }).read()).length, 1)
  assert.equal((await two.requests().read()).length, 0)
  assert.equal(await two.request(LIST_TWO).read(), null)
  await assert.rejects(two.wait(LIST_TWO, { timeout: 100 }), failsWith('ASSERTION_FAILED'))
  // Asked for again, the same: a case after it on the device is on it too
  assert.equal((await open('emulator-5554', null))?.adminUrl, one.adminUrl)
  await one.restore()
})

test("an iOS simulator's tunnel is an instance of the project's, named for its udid, as an Android device's; a case's net there is on it, and proxyLaunch has each launch hand the App its proxy, 127.0.0.1 and the instance's proxy port, which the simulator reaches on this Mac: as -TurtleProxy, and as TURTLE_PROXY with the library that sends its requests there. A device turtle run takes, by its id alone, has one too; a real iOS device has none, and no tunnel nothing (ios-net-simulator, net-no-app-change)", async () => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
  const udid = '1A2B3C4D-0000-4000-8000-0000000000A1'
  const simulator = { id: udid, platform: 'ios', type: 'simulator' } as const
  const own = await deviceTunnel({ adminUrl }, simulator)
  assert.notEqual(own, adminUrl)
  assert.ok((await instances()).includes(udid))
  assert.equal(await deviceTunnel({ adminUrl }, udid), own)
  const root = project()
  const net = await openNet({ adminUrl }, null, {
    id: 'DEMO-001',
    root,
    device: udid,
    platform: 'ios',
    type: 'simulator',
  })
  assert.equal(net?.adminUrl, own)

  const { proxy } = await tunnelHealth(own)
  const { exec, lines } = fakeExec(fakeSimulator())
  const launch = await proxyLaunch({ adminUrl }, udid, exec)
  assert.deepEqual(launch, {
    arguments: ['-TurtleProxy', `127.0.0.1:${proxy.port}`],
    environment: {
      DYLD_INSERT_LIBRARIES: launch.environment!.DYLD_INSERT_LIBRARIES,
      TURTLE_PROXY: `127.0.0.1:${proxy.port}`,
    },
  })
  const library = launch.environment!.DYLD_INSERT_LIBRARIES!
  assert.equal(dirname(library), join(process.env.XDG_CONFIG_HOME, 'turtle', 'ios'))
  assert.equal(readFileSync(library, 'utf8'), 'compiled')
  assert.deepEqual(await proxyLaunch(false, udid, exec), {})
  assert.equal(lines.length, 1)
  delete process.env.XDG_CONFIG_HOME

  const iphone = { id: '00008030-001A2B3C4D5E6F70', platform: 'ios', type: 'real' } as const
  assert.equal(await deviceTunnel({ adminUrl }, iphone), adminUrl)
  assert.ok(!(await instances()).includes(iphone.id))
})

test("a session open on an iOS simulator holds its tunnel as an Android device's does: a run or a session on another device through the same tunnel is refused, and says whose it is; a real iOS device's session, through the project's tunnel, is not compared (ios-net-simulator)", async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'turtle-net-'))
  const shared = 'http://127.0.0.1:8002'
  const udid = '1A2B3C4D-0000-4000-8000-0000000000A2'
  const net = { adminUrl, devices: { [udid]: shared, Pixel_8_API_35: shared } }
  const session = (id: string, type: 'simulator' | 'real') =>
    createSession(cwd, {
      project: 'ios-sim',
      device: { id, platform: 'ios', type, serial: null },
      app: { bundleId: 'com.example.app', snapshots: join(cwd, '.turtle', 'snapshots') },
      interrupts: null,
      network: { adminUrl: shared, scenario: null, touched: {} },
      startedAt: new Date().toISOString(),
    })

  session('00008030-001A2B3C4D5E6F70', 'real')
  await assertOwnTunnels(net, ['Pixel_8_API_35'], { cwd })

  const open = session(udid, 'simulator')
  await assert.rejects(assertOwnTunnels(net, ['Pixel_8_API_35'], { cwd }), (error) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, 'CONFIG_INVALID')
    assert.equal(
      error.message,
      `session ${open.id} is open on ${udid}, through the tunnel ${shared} that Pixel_8_API_35 ` +
        "goes through too: each would get the other's rules, state and requests",
    )
    return true
  })
})

test("deviceTunnel: net.devices first, adminUrl for a device not Android's or a tunnel with no instances, else the instance named for the device, which sync makes the same as adminUrl's again", async () => {
  const named = { adminUrl, devices: { 'emulator-5560': 'http://127.0.0.1:8002' } }
  assert.equal(
    await deviceTunnel(named, { id: 'emulator-5560', platform: 'android' }),
    'http://127.0.0.1:8002',
  )
  assert.equal(await deviceTunnel({ adminUrl }, { id: 'iPhone-16', platform: 'ios' }), adminUrl)
  assert.deepEqual(
    (await instances()).filter((name) => name === 'emulator-5560' || name === 'iPhone-16'),
    [],
  )

  // A name tunnel cannot hold: an adb serial over the network, say
  const odd = await deviceTunnel({ adminUrl }, { id: '192.168.1.5:5555', platform: 'android' })
  assert.ok((await instances()).includes('192.168.1.5_5555'))
  assert.equal(
    (await adminOf(adminUrl, 'GET', '/instances')).instances.find(
      ({ name }: { name: string }) => name === '192.168.1.5_5555',
    ).admin_url,
    odd,
  )

  // sync: what adminUrl's tunnel has now, and the instance has not yet
  await tunnel.setRule({ key: EVENTS, mode: 'json', json_response: {} })
  try {
    const keys = async () =>
      ((await adminOf(odd, 'GET', '/mocks')).mocks as Rule[]).map(({ key }) => key)
    const device = { id: '192.168.1.5:5555', platform: 'android' } as const
    assert.equal(await deviceTunnel({ adminUrl }, device), odd)
    assert.deepEqual(await keys(), [])
    assert.equal(await deviceTunnel({ adminUrl }, device, { sync: true }), odd)
    assert.deepEqual(await keys(), [EVENTS])
  } finally {
    await tunnel.deleteRule(EVENTS)
  }

  // A tunnel-use that opens no instances answers 404: adminUrl's, as before
  const old = createHttpServer((_req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(json({ detail: 'Not Found' }))
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => old.once('listening', resolve))
  after(() => old.close())
  const oldUrl = `http://127.0.0.1:${(old.address() as AddressInfo).port}`
  assert.equal(
    await deviceTunnel({ adminUrl: oldUrl }, { id: 'emulator-5562', platform: 'android' }),
    oldUrl,
  )
})

test("a case's net is on its device's tunnel: the scenario's rules and the reset go there, and the other tunnel is left as it was", async () => {
  const second = await startTunnel({ proxyHost: '127.0.0.1' })
  after(() => second.stop())
  const net = { adminUrl, devices: { Pixel_8_API_35_2: second.adminUrl } }
  const scenario = { mocks: [{ key: LIST_TWO, mode: 'json', json_response: { tabs: [] } }] }
  const root = project({ 'scenarios/seed.json': json(scenario) })

  const own = await openNet(net, 'scenarios/seed.json', {
    id: 'DEMO-001',
    root,
    device: 'Pixel_8_API_35_2',
  })

  assert.equal(own?.adminUrl, second.adminUrl)
  assert.deepEqual(
    (await second.listRules()).map(({ key }) => key),
    [LIST_TWO],
  )
  assert.deepEqual(await rules(), {})
  await own?.restore()
  assert.deepEqual(await second.listRules(), [])
})

test("the run's setup sets replay and the session on every tunnel turtle.config.ts names, and one that does not answer is TUNNEL_UNREACHABLE; under turtle run, on the tunnels of the devices it found alone", async () => {
  const second = await startTunnel({ proxyHost: '127.0.0.1' })
  after(() => second.stop())
  await tunnel.setConfig({ default_mode: 'passthrough', session: 'default' })
  await second.setConfig({ default_mode: 'passthrough', session: 'default' })

  await setup({
    metadata: {
      turtle: {
        net: { adminUrl, session: 'recorded', devices: { Pixel_8_API_35_2: second.adminUrl } },
      },
    },
  })

  for (const each of [tunnel, second]) {
    const { default_mode, session } = await each.getConfig()
    assert.deepEqual([default_mode, session], ['replay', 'recorded'])
  }
  const nowhere = await closedUrl()
  const off = {
    metadata: { turtle: { net: { adminUrl, devices: { Pixel_8_API_35_2: nowhere } } } },
  }
  await assert.rejects(setup(off), failsWith('TUNNEL_UNREACHABLE', { adminUrl: nowhere }))

  // Under turtle run, which hands over the devices it found: a device that is off has its tunnel
  // left alone, and one that is on not
  try {
    process.env.TURTLE_DEVICES = JSON.stringify(['Pixel_8_API_35'])
    await setup(off)
    process.env.TURTLE_DEVICES = JSON.stringify(['Pixel_8_API_35', 'Pixel_8_API_35_2'])
    await assert.rejects(setup(off), failsWith('TUNNEL_UNREACHABLE', { adminUrl: nowhere }))
    // No device of the run's own: adminUrl's alone, as before
    process.env.TURTLE_DEVICES = '[]'
    await setup(off)
  } finally {
    delete process.env.TURTLE_DEVICES
  }
  await tunnel.setConfig({ default_mode: 'replay', session: 'default' })
})

test("the run's setup, under turtle run, makes each device's instance the project's tunnel again and sets it to replay and the session; one a session of this directory is open on keeps its rules (per-device-tunnel)", async () => {
  const root = project()
  // A session open on emulator-5572, with a rule of its own on its instance
  const device = (id: string) => ({ id, platform: 'android' }) as const
  const kept = await deviceTunnel({ adminUrl }, device('emulator-5572'))
  await adminOf(kept, 'PATCH', '/mocks', { key: ITEMS, mode: 'json', json_response: {} })
  const session = {
    id: 's1',
    startedAt: new Date().toISOString(),
    closedAt: null,
    device: { id: 'emulator-5572', platform: 'android', serial: 'emulator-5572' },
    network: { adminUrl: kept, scenario: null, touched: {} },
  }
  mkdirSync(join(root, '.turtle', 'sessions', 's1'), { recursive: true })
  writeFileSync(join(root, '.turtle', 'sessions', 's1', 'session.json'), json(session))
  // emulator-5570's instance from before, with a rule the project's tunnel has no more; a session
  // left open on it that never reached its tunnel holds no rules there
  const made = await deviceTunnel({ adminUrl }, device('emulator-5570'))
  await adminOf(made, 'PATCH', '/mocks', {
    key: `GET:${HOST}/gone`,
    mode: 'json',
    json_response: {},
  })
  const unreached = { ...session, id: 's0', device: { ...session.device, id: 'emulator-5570' } }
  mkdirSync(join(root, '.turtle', 'sessions', 's0'), { recursive: true })
  writeFileSync(
    join(root, '.turtle', 'sessions', 's0', 'session.json'),
    json({ ...unreached, network: null }),
  )
  // What the project's tunnel has now, and the instances have not
  await tunnel.setConfig({ default_mode: 'passthrough', session: 'default' })
  await tunnel.setRule({ key: EVENTS, mode: 'json', json_response: {} })
  await tunnel.decrypt('api.example.test')

  try {
    process.env.TURTLE_DEVICES = JSON.stringify(['emulator-5570', 'emulator-5572'])
    await setup({
      configFile: join(root, 'turtle.config.ts'),
      projects: [{ use: { platform: 'android' } }],
      metadata: { turtle: { net: { adminUrl, session: 'recorded' } } },
    })
  } finally {
    delete process.env.TURTLE_DEVICES
    await tunnel.deleteRule(EVENTS)
    await tunnel.decrypt('api.example.test', { remove: true })
  }

  const keys = async (url: string) =>
    ((await adminOf(url, 'GET', '/mocks')).mocks as Rule[]).map(({ key }) => key)
  assert.deepEqual(await keys(made), [EVENTS])
  assert.deepEqual(await keys(kept), [ITEMS])
  for (const url of [made, kept]) {
    const { default_mode, session: named } = await adminOf(url, 'GET', '/config')
    assert.deepEqual([default_mode, named], ['replay', 'recorded'], url)
  }
  assert.ok(
    (await adminOf(made, 'GET', '/config')).ssl_proxying.include.includes('api.example.test'),
  )
  // Only Android's devices in the run: the project's tunnel is no device's, and left as it was
  assert.equal((await tunnel.getConfig()).default_mode, 'passthrough')
  // A project not Android's beside them goes through it: it is the run's as well
  try {
    process.env.TURTLE_DEVICES = JSON.stringify([])
    await setup({
      configFile: join(root, 'turtle.config.ts'),
      projects: [{ use: { platform: 'android' } }, { use: { platform: 'ios' } }],
      metadata: { turtle: { net: { adminUrl, session: 'recorded' } } },
    })
  } finally {
    delete process.env.TURTLE_DEVICES
  }
  assert.equal((await tunnel.getConfig()).default_mode, 'replay')
  await tunnel.setConfig({ default_mode: 'replay', session: 'default' })
})

test("the run's setup, under turtle run, points each Android device's proxy at its own tunnel, and its teardown puts it back, those before one that fails and those a setup still going on sets among them; a simulator's, and every device's where Playwright runs alone, it leaves (net-no-app-change)", async () => {
  process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), 'turtle-config-'))
  const emulator = new FakeProxy({ global: '192.0.2.1:3128' })
  const phone = new FakeProxy()
  const adb: Adb = (args) => (args[1] === 'R5CT1234' ? phone : emulator).adb()(args)
  const config = {
    configFile: join(project(), 'turtle.config.ts'),
    projects: [{ use: { platform: 'android' } }],
    metadata: { turtle: { net: { adminUrl } } },
  }
  const portOf = async (id: string) => {
    const health = await tunnelHealth(await deviceTunnel({ adminUrl }, id))
    return health.proxy.port
  }
  const changed = () => emulator.writes.length + phone.writes.length

  // Playwright alone says nothing of its devices
  await setup(config, { adb })
  await teardown()
  assert.equal(changed(), 0)

  process.env.TURTLE_DEVICES = JSON.stringify(['Pixel_8', 'R5CT1234', 'A-UDID', 'Pixel_8'])
  process.env.TURTLE_ANDROID_DEVICES = JSON.stringify([
    { project: 'android-emu', id: 'Pixel_8', serial: 'emulator-5554' },
    { project: 'phone', id: 'R5CT1234', serial: 'R5CT1234' },
  ])
  try {
    await setup(config, { adb })
    const port = await portOf('R5CT1234')
    assert.deepEqual(emulator.state, [`10.0.2.2:${await portOf('Pixel_8')}`, {}])
    assert.deepEqual(phone.state, [`127.0.0.1:${port}`, { [port]: String(port) }])
    assert.equal(changed(), 3)
    await teardown()
    assert.deepEqual(emulator.state, ['192.0.2.1:3128', {}])
    assert.deepEqual(phone.state, [':0', {}])

    // The second device does not take it: the first is as it was, and the setup's failure is said
    phone.failing = 'settings put'
    await assert.rejects(setup(config, { adb }), /device offline/)
    await teardown()
    assert.deepEqual(emulator.state, ['192.0.2.1:3128', {}])
    phone.failing = undefined

    // A Ctrl-C as the first is set: Playwright goes on to the teardown, the setup not done
    const before = changed()
    let going: Promise<void> | undefined
    const caught: Adb = (args) => {
      if (args.includes('put')) going ??= teardown()
      return adb(args)
    }
    await setup(config, { adb: caught })
    await going
    assert.deepEqual(
      [emulator.state, phone.state],
      [
        ['192.0.2.1:3128', {}],
        [':0', {}],
      ],
    )
    assert.equal(changed(), before + 2)

    // Gone as the run ends: the run's end says how to put it back, and fails nothing
    await setup(config, { adb })
    phone.failing = 'settings put'
    const said: string[] = []
    const { write } = process.stderr
    process.stderr.write = ((text: string) => said.push(text) > 0) as typeof write
    await teardown().finally(() => (process.stderr.write = write))
    assert.deepEqual(said, [
      'turtle: the proxy of R5CT1234 is not put back: adb: device offline. ' +
        'npx turtle device restore --project phone --device R5CT1234 does, once the device answers\n',
    ])
    assert.deepEqual(emulator.state, ['192.0.2.1:3128', {}])
  } finally {
    delete process.env.TURTLE_DEVICES
    delete process.env.TURTLE_ANDROID_DEVICES
    delete process.env.XDG_CONFIG_HOME
  }
})

test("the run's setup with Playwright alone, whose devices turtle cannot tell, makes each instance the project's tunnel has opened the project's again and sets it to replay and the session, but one whose device a session of this directory holds (per-device-tunnel)", async () => {
  const root = project()
  const device = (id: string) => ({ id, platform: 'android' }) as const
  const stale = await deviceTunnel({ adminUrl }, device('emulator-5574'))
  await adminOf(stale, 'PATCH', '/mocks', {
    key: `GET:${HOST}/gone`,
    mode: 'json',
    json_response: {},
  })
  const held = await deviceTunnel({ adminUrl }, device('emulator-5576'))
  await adminOf(held, 'PATCH', '/mocks', { key: ITEMS, mode: 'json', json_response: {} })
  const session = {
    id: 's2',
    startedAt: new Date().toISOString(),
    closedAt: null,
    device: { id: 'emulator-5576', platform: 'android', serial: 'emulator-5576' },
    network: { adminUrl: held, scenario: null, touched: {} },
  }
  mkdirSync(join(root, '.turtle', 'sessions', 's2'), { recursive: true })
  writeFileSync(join(root, '.turtle', 'sessions', 's2', 'session.json'), json(session))
  await tunnel.setConfig({ default_mode: 'passthrough', session: 'default' })
  await tunnel.setRule({ key: EVENTS, mode: 'json', json_response: {} })

  try {
    await setup({
      configFile: join(root, 'turtle.config.ts'),
      projects: [{ use: { platform: 'android' } }],
      metadata: { turtle: { net: { adminUrl, session: 'recorded' } } },
    })
  } finally {
    await tunnel.deleteRule(EVENTS)
  }

  const keys = async (url: string) =>
    ((await adminOf(url, 'GET', '/mocks')).mocks as Rule[]).map(({ key }) => key)
  assert.deepEqual(await keys(stale), [EVENTS])
  assert.deepEqual(await keys(held), [ITEMS])
  for (const url of [adminUrl, stale, held]) {
    const { default_mode, session: named } = await adminOf(url, 'GET', '/config')
    assert.deepEqual([default_mode, named], ['replay', 'recorded'], url)
  }
  await tunnel.setConfig({ default_mode: 'replay', session: 'default' })
})

test('a tunnel that refuses in words, an error page and no JSON, is USAGE with those words, not a crash', async (t) => {
  const page = createHttpServer((_req, res) => {
    res.writeHead(500, { 'content-type': 'text/plain' })
    res.end('Internal Server Error\n')
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => page.once('listening', resolve))
  t.after(() => page.close())
  const url = `http://127.0.0.1:${(page.address() as AddressInfo).port}`

  await assert.rejects(
    deviceTunnel({ adminUrl: url }, { id: 'emulator-5578', platform: 'android' }),
    (error) => {
      assert.ok(error instanceof TurtleError, String(error))
      assert.equal(error.code, 'USAGE')
      assert.equal(error.message, 'tunnel refused POST /instances: Internal Server Error')
      return true
    },
  )
})

test('requests() counts what a wildcard key matches, from the start of the step', async () => {
  const net = await seeded()
  await send('PUT', '/item/1', { body: { action: 3 } })
  await send('PUT', '/item/2/mark', { body: { action: 1 } })
  await send('GET', '/list_two')

  assert.equal((await net.requests({ key: ITEMS }).read()).length, 2)
  assert.equal((await net.requests().read()).length, 3)
  assert.equal((await net.requests({ key: `GET:/list_two` }).read()).length, 1)

  await net.stepStarted()
  assert.deepEqual(await net.requests({ key: ITEMS }).read(), [])
  await send('PUT', '/item/3', { body: { action: 2 } })
  assert.equal((await net.requests({ key: ITEMS }).read()).length, 1)
  // The whole case, from the seq it started at
  assert.equal((await net.requests({ key: ITEMS, since: net.since }).read()).length, 3)

  await net.restore()
})

test('requests() takes fields of the JSON body and of the query, in part', async () => {
  const net = await seeded()
  await send('PUT', '/item/1', { body: { action: 3, source: 'tab_one' } })
  await send('PUT', '/item/1', {
    body: { action: 2, source: 'tab_one', note: { msg: 'hi', ts: 1 }, ids: ['a', 'b'] },
  })
  await send('GET', '/list_two?tab=all&cursor=page-2&n=20')
  await send('GET', '/list_two?tab=all')
  const count = async (filter: Parameters<CaseNet['requests']>[0]) =>
    (await net.requests(filter).read()).length

  assert.equal(await count({ key: ITEMS, body: { action: 2 } }), 1)
  assert.equal(await count({ key: ITEMS, body: { source: 'tab_one' } }), 2)
  assert.equal(await count({ key: ITEMS, body: { action: 2, note: { msg: 'hi' } } }), 1)
  assert.equal(await count({ key: ITEMS, body: { ids: ['a', 'b'] } }), 1)
  // An array is matched whole, element by element
  assert.equal(await count({ key: ITEMS, body: { ids: ['a'] } }), 0)
  assert.equal(await count({ key: ITEMS, body: { action: '2' } }), 0)
  assert.equal(await count({ key: ITEMS, body: { action: 5 } }), 0)
  // A request without a JSON body has none of its fields
  assert.equal(await count({ key: LIST_TWO, body: { tab: 'all' } }), 0)
  assert.equal(await count({ key: LIST_TWO, query: { tab: 'all' } }), 2)
  assert.equal(await count({ key: LIST_TWO, query: { tab: 'all', cursor: 'page-2', n: 20 } }), 1)
  assert.equal(await count({ key: LIST_TWO, query: { cursor: 'page-3' } }), 0)

  await net.restore()
})

test('a string that holds JSON is compared by its content where the expectation has an object or an array there; where it has a string, as a string', () => {
  const props = json({ tab: 'tab_one', position: 2 })
  assert.ok(matchesPartly({ props: { tab: 'tab_one' } }, { props }))
  assert.ok(matchesPartly({ props: { tab: 'tab_one', position: 2 } }, { props }))
  assert.ok(!matchesPartly({ props: { tab: 'tab_two' } }, { props }))
  // A string in a string, and an array in one
  assert.ok(
    matchesPartly({ outer: { inner: { tab: 'tab_one' } } }, { outer: json({ inner: props }) }),
  )
  assert.ok(matchesPartly({ ids: ['a', 'b'] }, { ids: json(['a', 'b']) }))
  assert.ok(!matchesPartly({ ids: ['a'] }, { ids: json(['a', 'b']) }))
  // A string that holds no JSON, or JSON of another kind, has none of the fields
  assert.ok(!matchesPartly({ props: { tab: 'tab_one' } }, { props: 'tab=tab_one' }))
  assert.ok(!matchesPartly({ props: { tab: 'tab_one' } }, { props: 'null' }))
  assert.ok(!matchesPartly({ ids: ['a'] }, { ids: json({ 0: 'a' }) }))
  // A string, a number, null expected: equal, as before
  assert.ok(matchesPartly({ props }, { props }))
  assert.ok(!matchesPartly({ props: json({ position: 2, tab: 'tab_one' }) }, { props }))
  assert.ok(!matchesPartly({ n: 2 }, { n: '2' }))
  assert.ok(!matchesPartly({ n: null }, { n: 'null' }))
})

test('toHaveJson, .not.toHaveJson and requests({ body }) read a field that holds JSON by its content', async () => {
  const net = await seeded()
  const { expect } = matchers()
  await send('PUT', '/item/1', {
    body: { action: 2, props: json({ tab: 'tab_one', position: 2 }) },
  })
  const item = net.request(ITEMS)

  await expect(item).toHaveJson({ action: 2, props: { tab: 'tab_one' } })
  await expect(item).not.toHaveJson({ props: { tab: 'tab_two' } })
  await assert.rejects(
    expect(item).not.toHaveJson({ props: { position: 2 } }),
    failsWith('ASSERTION_FAILED'),
  )
  assert.equal(
    (await net.requests({ key: ITEMS, body: { props: { position: 2 } } }).read()).length,
    1,
  )
  assert.equal(
    (await net.requests({ key: ITEMS, body: { props: { position: 3 } } }).read()).length,
    0,
  )

  await net.restore()
})

test('request(key) is the newest request the key matches since the step began; request(seq) is that one', async () => {
  const net = await seeded()
  await send('PUT', '/item/1', { body: { action: 3 } })
  await send('PUT', '/item/1', { body: { action: 2 } })
  await send('GET', '/list_two')

  const newest = await net.request(ITEMS).read()
  assert.deepEqual(newest?.request.body, { action: 2 })
  const [first] = await net.requests({ key: ITEMS }).read()
  assert.deepEqual((await net.request(first!).read())?.request.body, { action: 3 })
  assert.equal((await net.request(LIST_TWO).read())?.response?.status, 200)

  await net.stepStarted()
  assert.equal(await net.request(ITEMS).read(), null)
  assert.equal(await net.request(10_000_000).read(), null)

  await net.restore()
})

test('a header tunnel redacts reads [REDACTED]: no token gets out of the log', async () => {
  const net = await seeded()
  await send('GET', '/list_two', {
    headers: { authorization: 'Bearer secret', 'x-app': '10.11' },
  })

  const exchange = await net.request(LIST_TWO).read()

  assert.equal(exchange?.request.headers.authorization, '[REDACTED]')
  assert.equal(exchange?.request.headers['x-app'], '10.11')
  assert.doesNotMatch(JSON.stringify(exchange), /secret/)
  await net.restore()
})

test("the names net.redact gives turtle.config.ts are redacted as turtle's own: a bare code, which turtle's words leave as a value a case asserts on", async () => {
  const root = project()
  const net = await openNet({ adminUrl, redact: ['code'] }, null, {
    id: 'DEMO-001',
    root,
    device: 'Pixel_8_API_35',
  })
  assert.ok(net)
  await send('POST', '/sign_in', { body: { phone: '5550100', code: '246810' } })

  const exchange = await net.request(`POST:${HOST}/sign_in`).read()

  assert.deepEqual(exchange?.request.body, { phone: '5550100', code: '[REDACTED]' })
  const plain = await caseNet()
  await send('POST', '/sign_in', { body: { code: 0 } })
  assert.deepEqual((await plain.request(`POST:${HOST}/sign_in`).read())?.request.body, { code: 0 })
})

test("redaction() keeps tunnel's answer to GET /config, not a failure to get one: the next call asks again", async () => {
  let asked = 0
  const server = createHttpServer((request, response) => {
    if (request.url === '/__admin__/requests?last=1') {
      return void response.writeHead(200).end(json({ last_seq: 0 }))
    }
    // What every case starts with
    if (request.url === '/__admin__/state/reset') return void response.writeHead(200).end('{}')
    asked += 1
    // A tunnel that is gone for a moment
    if (asked === 1) return void response.destroy()
    response.writeHead(200).end(json({ redact_headers: ['x-signed-id'] }))
  })
  server.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  after(() => server.close())
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const net = await openNet({ adminUrl: url }, null, {
    id: 'DEMO-001',
    root: project(),
    device: 'Pixel_8_API_35',
  })

  await assert.rejects(net!.redaction(), failsWith('TUNNEL_UNREACHABLE'))
  const redact = await net!.redaction()

  assert.equal(redact.text('X-Signed-Id: made-up'), 'X-Signed-Id: [REDACTED]')
  assert.equal(asked, 2)
  await net!.redaction()
  assert.equal(asked, 2)
})

test("stepExchanges() is the step's exchanges, oldest first, each in full and redacted, as a failed step keeps them", async () => {
  const net = await seeded()
  await send('GET', '/list_two')
  await net.stepStarted()
  await send('PUT', '/item/1', {
    body: { action: 3 },
    headers: { authorization: 'Bearer secret' },
  })
  await send('GET', '/list_two?tab=all')

  const exchanges = await net.stepExchanges()

  assert.deepEqual(
    exchanges.map(({ request, response }) => [request.method, request.path, response?.status]),
    [
      ['PUT', '/item/1', 200],
      ['GET', '/list_two', 200],
    ],
  )
  assert.deepEqual(exchanges[0]!.request.body, { action: 3 })
  assert.equal(exchanges[0]!.request.headers.authorization, '[REDACTED]')
  assert.doesNotMatch(JSON.stringify(exchanges), /secret/)
  await net.stepStarted()
  assert.deepEqual(await net.stepExchanges(), [])
  await net.restore()
})

test('an exchange is redacted wherever a token can be: headers by name, JSON by key, text bodies and the URL as text, and the answer too; matchers read it so', async () => {
  const jwt = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl'
  const scenario = {
    mocks: [
      { key: `POST:${HOST}/login`, mode: 'json', json_response: { token: 'made-up', user: 'Ada' } },
      { key: `POST:${HOST}/log`, mode: 'json', json_response: {} },
    ],
  }
  const net = await caseNet({ 'scenarios/login.json': json(scenario) }, 'scenarios/login.json')
  const { expect } = matchers()
  await send('POST', `/login?access_token=made-up&tab=all`, {
    body: { appInstanceIdToken: jwt, action: 3 },
    headers: { 'x-goog-firebase-installations-auth': 'made-up-fis', 'x-app': '10.11' },
  })
  await send('POST', '/log', { text: 'grant=x&client_secret=made-up' })

  const [login, log] = await net.stepExchanges()

  assert.deepEqual(
    [
      login?.request.headers['x-goog-firebase-installations-auth'],
      login?.request.headers['x-app'],
      login?.request.body,
      login?.request.query,
      login?.request.url,
      login?.response?.body,
    ],
    [
      '[REDACTED]',
      '10.11',
      { appInstanceIdToken: '[REDACTED]', action: 3 },
      { access_token: '[REDACTED]', tab: 'all' },
      `http://${HOST}/login?access_token=[REDACTED]&tab=all`,
      { token: '[REDACTED]', user: 'Ada' },
    ],
  )
  assert.equal(log?.request.body, 'grant=x&client_secret=[REDACTED]')
  assert.doesNotMatch(JSON.stringify([login, log]), /made-up|eyJ/)
  const request = net.request(`POST:${HOST}/login`)
  await expect(request).toHaveHeader('x-goog-firebase-installations-auth', '[REDACTED]')
  await expect(request).toHaveJson({ appInstanceIdToken: '[REDACTED]', action: 3 })
  await expect(request).toHaveQuery({ access_token: '[REDACTED]' })
  await net.restore()
})

test('requests({ query }) and toHaveQuery read the same query, redacted: a request the one finds, the other finds', async () => {
  const net = await seeded()
  const { expect } = matchers()
  await send('GET', '/list_two?access_token=made-up&tab=all')
  const listTwo = net.request(LIST_TWO)
  const count = async (query: Record<string, string>) =>
    (await net.requests({ key: LIST_TWO, query }).read()).length

  assert.equal(await count({ access_token: '[REDACTED]', tab: 'all' }), 1)
  await expect(listTwo).toHaveQuery({ access_token: '[REDACTED]', tab: 'all' })
  assert.equal(await count({ access_token: 'made-up' }), 0)
  await assert.rejects(
    expect(listTwo).toHaveQuery({ access_token: 'made-up' }),
    failsWith('ASSERTION_FAILED'),
  )
  await net.restore()
})

test('a path keeps a name and a colon, which is a route: a JWT or a Bearer token alone goes from the path and the URL, and the query goes by name', async () => {
  const jwt = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl'
  const net = await caseNet()
  await send('GET', '/v1/users/auth:verify')
  await send('GET', `/v1/t/${jwt}/auth:verify?session=made-up&tab=all`)

  const [verify, token] = await net.stepExchanges()

  assert.equal(verify?.request.path, '/v1/users/auth:verify')
  assert.equal(verify?.request.url, `http://${HOST}/v1/users/auth:verify`)
  assert.equal(token?.request.path, '/v1/t/[REDACTED]/auth:verify')
  assert.equal(
    token?.request.url,
    `http://${HOST}/v1/t/[REDACTED]/auth:verify?session=[REDACTED]&tab=all`,
  )
})

test('wait resolves with the seqs once the requests have come, and is ASSERTION_FAILED when they do not', async () => {
  const net = await seeded()
  const waiting = net.wait(LIST_TWO, { count: 2, timeout: 2_000 })
  await send('GET', '/list_two')
  await send('GET', '/list_two')

  const seqs = await waiting
  assert.equal(seqs.length, 2)
  assert.deepEqual(seqs, await net.requests({ key: LIST_TWO }).read())

  await net.stepStarted()
  const started = performance.now()
  await assert.rejects(
    net.wait(LIST_TWO, { timeout: 100 }),
    (error: unknown) =>
      failsWith('ASSERTION_FAILED', { key: LIST_TWO, seqs: [], wanted: 1 })(error) &&
      /^net\.wait\('GET:api\.example\.test\/list_two'\): 0 of 1 requests after 100 ms$/.test(
        (error as Error).message,
      ),
  )
  assert.ok(performance.now() - started >= 100)
  await net.restore()
})

test('fault makes an endpoint go wrong, and restore puts back what it had', async () => {
  await tunnel.setRule({ key: LIST_TWO, mode: 'json', json_response: { mine: true } })
  const before = await rules()
  const net = await caseNet()

  await net.fault(LIST_TWO, 'status', { status: 503, body: { code: 50300 } })
  assert.equal(await send('GET', '/list_two'), 503)
  await net.fault(`GET:${HOST}/feed`, 'close')
  await assert.rejects(send('GET', '/feed'))
  await net.fault(`GET:${HOST}/slow`, 'delay', { ms: 300 })
  await net.fault(`GET:${HOST}/hang`, 'hang', { ms: 200 })
  await net.fault(`GET:${HOST}/bad`, 'garbage')
  const now = await rules()
  assert.deepEqual(
    [now[`GET:${HOST}/slow`]?.response_delay, now[`GET:${HOST}/hang`]?.fault_seconds],
    [0.3, 0.2],
  )
  assert.equal(now[`GET:${HOST}/bad`]?.fault, 'garbage')
  await assert.rejects(net.fault(LIST_TWO, 'delay'), failsWith('USAGE'))
  await assert.rejects(net.fault(LIST_TWO, 'status'), failsWith('USAGE'))

  await net.restore()
  assert.deepEqual(await rules(), before)
  await restoreRules(adminUrl, { [LIST_TWO]: null })
})

test('a fault starts from what answered the key before any fault: a wider rule, or the mode', async () => {
  // A server of the App's, every POST under the host passed to it, as a live setup has it
  const server = createHttpServer((_, res) => {
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"live":true}')
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  after(() => server.close())
  const target = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const WIDE = `POST:${HOST}/*`
  await tunnel.setRule({ key: WIDE, mode: 'passthrough', target })
  const before = await rules()
  const net = await caseNet()
  const ORDERS = `POST:${HOST}/orders`
  const timed = async () => {
    const started = performance.now()
    const status = await send('POST', '/orders', { body: {} })
    return { status, held: performance.now() - started >= 200 }
  }

  // A key with no rule of its own: the delay passes it on as the wider rule did
  await net.fault(ORDERS, 'delay', { ms: 200 })
  assert.deepEqual(await timed(), { status: 200, held: true })
  // A delay after a status fault takes its place, and a status after a delay
  await net.fault(ORDERS, 'status', { status: 500 })
  assert.deepEqual(await timed(), { status: 500, held: false })
  await net.fault(ORDERS, 'delay', { ms: 200 })
  assert.deepEqual(await timed(), { status: 200, held: true })
  // No rule answers it: the mode does, replay here, which has nothing recorded
  await net.fault(`POST:${HOST}/elsewhere`.replace(HOST, 'other.example.test'), 'delay', {
    ms: 10,
  })
  assert.equal((await rules())[`POST:other.example.test/elsewhere`]?.mode, 'replay')

  await net.restore()
  assert.deepEqual(await rules(), before)
  await restoreRules(adminUrl, { [WIDE]: null })
})

test('a fault on a key with a rule of its own keeps the rule but for the fault', async () => {
  await tunnel.setRule({ key: LIST_TWO, mode: 'json', json_response: { mine: true } })
  const net = await caseNet()
  await net.fault(LIST_TWO, 'status', { status: 503 })
  await net.fault(LIST_TWO, 'delay', { ms: 50 })
  const now = (await rules())[LIST_TWO]
  assert.deepEqual(
    [now?.mode, now?.json_response, now?.status_code, now?.response_delay],
    ['json', { mine: true }, 200, 0.05],
  )
  await net.restore()
  await restoreRules(adminUrl, { [LIST_TWO]: null })
})

test("unfault puts a key back as it was before the case's first fault on it: the scenario's rule whole, or none where a wider rule or the mode answered; a key with no fault is USAGE", async () => {
  const scenario = { mocks: [{ key: LIST_TWO, mode: 'json', json_response: { tabs: [] } }] }
  const net = await caseNet({ 's.json': json(scenario) }, 's.json')
  const applied = await rules()

  await net.fault(LIST_TWO, 'status', { status: 503 })
  await net.fault(LIST_TWO, 'delay', { ms: 50 })
  await net.fault(ITEMS, 'close')
  await net.unfault(LIST_TWO)
  await net.unfault(ITEMS)
  assert.deepEqual(await rules(), applied)
  assert.equal(await send('GET', '/list_two'), 200)
  // Undone, a key has no fault to undo; the next fault starts from the scenario's rule again
  await assert.rejects(net.unfault(LIST_TWO), failsWith('USAGE'))
  await assert.rejects(net.unfault(EVENTS), failsWith('USAGE'))
  await net.fault(LIST_TWO, 'status', { status: 500 })
  await net.unfault(LIST_TWO)
  assert.deepEqual(await rules(), applied)
  // A key is the rule's however it is spelled: the method and the host in any case
  const spelled = LIST_TWO.replace('GET', 'get').replace(HOST, HOST.toUpperCase())
  await net.fault(spelled, 'status', { status: 500 })
  await net.unfault(LIST_TWO)
  assert.deepEqual(await rules(), applied)
  await net.fault(LIST_TWO, 'close')
  await net.unfault(spelled)
  assert.deepEqual(await rules(), applied)

  await net.restore()
  assert.deepEqual(await rules(), {})
})

test('canonicalKey spells a key as tunnel does: the method in capitals, the host in small letters, a * host left off, a port without leading zeros; one that does not read as written', () => {
  assert.equal(canonicalKey('get:API.Example.test/List'), 'GET:api.example.test/List')
  assert.equal(canonicalKey('POST:*/a/*'), 'POST:/a/*')
  assert.equal(canonicalKey('GET:api.example.test:0443/x'), 'GET:api.example.test:443/x')
  assert.equal(canonicalKey('GET:/x'), 'GET:/x')
  assert.equal(canonicalKey('nonsense'), 'nonsense')
})

test("apply makes each rule it names the file's, whole: no field a fault, an earlier scenario or a person set stays, and a fault after it starts from the file's rule", async () => {
  await tunnel.setRule({ key: LIST_TWO, mode: 'json', json_response: {}, response_delay: 0.5 })
  const before = await rules()
  const files = {
    'error.json': json({
      mocks: [{ key: LIST_TWO, mode: 'json', json_response: { code: 1 }, status_code: 500 }],
    }),
    'ok.json': json({ mocks: [{ key: LIST_TWO, mode: 'json', json_response: { tabs: [] } }] }),
  }
  const net = await caseNet(files, 'error.json')
  const rule = async () => {
    const now = (await rules())[LIST_TWO]
    return [now?.json_response, now?.status_code, now?.response_delay, now?.fault]
  }
  assert.deepEqual(await rule(), [{ code: 1 }, 500, 0, 'none'])

  await net.apply('ok.json')
  assert.deepEqual(await rule(), [{ tabs: [] }, 200, 0, 'none'])
  await net.fault(LIST_TWO, 'close')
  await net.fault(LIST_TWO.replace(HOST, HOST.toUpperCase()), 'delay', { ms: 50 })
  await net.apply('ok.json')
  assert.deepEqual(await rule(), [{ tabs: [] }, 200, 0, 'none'])
  assert.equal(await send('GET', '/list_two'), 200)
  await assert.rejects(net.unfault(LIST_TWO), failsWith('USAGE'))
  await assert.rejects(net.unfault(LIST_TWO.replace(HOST, HOST.toUpperCase())), failsWith('USAGE'))
  await net.fault(LIST_TWO, 'status', { status: 503 })
  assert.deepEqual(await rule(), [{}, 503, 0, 'none'])

  await net.restore()
  assert.deepEqual(await rules(), before)
  await restoreRules(adminUrl, { [LIST_TWO]: null })
})

// ---- The network matchers

/** The runner's timeout here, in ms */
const TIMEOUT = 50

function matchers() {
  const soft: TurtleError[] = []
  const logged: Checked[] = []
  const expect = createExpect({
    timeout: () => TIMEOUT,
    failSoftly: (error) => void soft.push(error as TurtleError),
    log: (checked) => void logged.push(checked),
  })
  return { expect, soft, logged }
}

/** A failure with this code and this Tier0Failure, its elapsed aside */
function failure(code: string, expected: Omit<Tier0Failure, 'elapsed'>) {
  return (error: unknown) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal(error.code, code)
    const { elapsed, ...rest } = error.data as Tier0Failure
    assert.deepEqual(rest, expected)
    assert.ok(elapsed >= TIMEOUT, `elapsed ${elapsed}`)
    return true
  }
}

test('a request matcher logs the request it read by its seq, passed or failed, as it logs what it expected and read', async () => {
  const net = await seeded()
  const { expect, logged } = matchers()
  const listTwo = net.request(LIST_TWO)
  const target = "net.request('GET:api.example.test/list_two')"

  await expect(listTwo)
    .toHaveStatus(200)
    .catch(() => undefined)
  await send('GET', '/list_two')
  const [seq] = await net.requests({ key: LIST_TWO }).read()
  await expect(listTwo).toHaveStatus(200)
  await expect(listTwo)
    .toHaveStatus(500)
    .catch(() => undefined)

  assert.deepEqual(
    logged.map(({ assertion }) => assertion),
    [
      { matcher: 'toHaveStatus', target, expected: 200, actual: null },
      { matcher: 'toHaveStatus', target, expected: 200, actual: 200, seq },
      { matcher: 'toHaveStatus', target, expected: 500, actual: 200, seq },
    ],
  )
  await net.restore()
})

test('toHaveStatus: the status the request was answered with', async () => {
  const net = await seeded()
  const { expect } = matchers()
  const listTwo = net.request(LIST_TWO)
  const locator = "net.request('GET:api.example.test/list_two')"

  await assert.rejects(
    expect(listTwo).toHaveStatus(200),
    failure('ASSERTION_FAILED', {
      kind: 'not-found',
      matcher: 'toHaveStatus',
      expected: 200,
      actual: null,
      locator,
    }),
  )
  await assert.rejects(
    expect(listTwo).not.toHaveStatus(200),
    failure('ASSERTION_FAILED', {
      kind: 'not-found',
      matcher: 'not.toHaveStatus',
      expected: 200,
      actual: null,
      locator,
    }),
  )
  await send('GET', '/list_two')
  await expect(listTwo).toHaveStatus(200)
  await expect(listTwo).not.toHaveStatus(500)
  await assert.rejects(
    expect(listTwo).toHaveStatus(500),
    (error: unknown) =>
      failure('ASSERTION_FAILED', {
        kind: 'mismatch',
        matcher: 'toHaveStatus',
        expected: 500,
        actual: 200,
        locator,
      })(error) &&
      (error as Error).message === `expect(${locator}).toHaveStatus(500): got 200 after 50 ms`,
  )
  await assert.rejects(
    expect(listTwo).not.toHaveStatus(200),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'not.toHaveStatus',
      expected: 200,
      actual: 200,
      locator,
    }),
  )
  await net.restore()
})

test('toHaveJson: the fields of the JSON body the App sent, in part', async () => {
  const net = await seeded()
  const { expect } = matchers()
  await send('PUT', '/item/1', {
    body: { action: 2, note: { msg: 'hi', ts: 1 }, rows: [{ id: 'a', n: 1 }, { id: 'b' }] },
  })
  const item = net.request(ITEMS)

  await expect(item).toHaveJson({ action: 2, note: { msg: 'hi' } })
  await expect(item).toHaveJson({ rows: [{ id: 'a' }, { id: 'b' }] })
  await expect(item).not.toHaveJson({ action: 3 })
  await assert.rejects(
    expect(item).toHaveJson({ rows: [{ id: 'a' }] }),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveJson',
      expected: "{ rows: [{ id: 'a' }] }",
      actual: '{"action":2,"note":{"msg":"hi","ts":1},"rows":[{"id":"a","n":1},{"id":"b"}]}',
      locator: "net.request('PUT:api.example.test/item/*')",
    }),
  )
  await assert.rejects(
    expect(item).not.toHaveJson({ action: 2 }),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'not.toHaveJson',
      expected: '{ action: 2 }',
      actual: '{"action":2,"note":{"msg":"hi","ts":1},"rows":[{"id":"a","n":1},{"id":"b"}]}',
      locator: "net.request('PUT:api.example.test/item/*')",
    }),
  )
  // A request with no JSON body has none of the fields
  await send('GET', '/list_two')
  await assert.rejects(
    expect(net.request(LIST_TWO)).toHaveJson({ tab: 'all' }),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveJson',
      expected: "{ tab: 'all' }",
      actual: null,
      locator: "net.request('GET:api.example.test/list_two')",
    }),
  )
  await net.restore()
})

test('toHaveHeader: a header the App sent, by its name in any case, after redaction', async () => {
  const net = await seeded()
  const { expect } = matchers()
  await send('GET', '/list_two', {
    headers: { 'X-App': '2.11.0', authorization: 'Bearer secret' },
  })
  const listTwo = net.request(LIST_TWO)

  await expect(listTwo).toHaveHeader('x-app', '2.11.0')
  await expect(listTwo).toHaveHeader('X-APP', /^2\./)
  await expect(listTwo).toHaveHeader('Authorization', '[REDACTED]')
  await expect(listTwo).not.toHaveHeader('x-app', '9.0')
  await assert.rejects(
    expect(listTwo).toHaveHeader('authorization', 'Bearer secret'),
    (error: unknown) =>
      failure('ASSERTION_FAILED', {
        kind: 'mismatch',
        matcher: 'toHaveHeader',
        expected: 'Bearer secret',
        actual: '[REDACTED]',
        locator: "net.request('GET:api.example.test/list_two')",
      })(error) && !(error as Error).message.includes('Bearer secret"'),
  )
  await assert.rejects(
    expect(listTwo).not.toHaveHeader('x-app', '2.11.0'),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'not.toHaveHeader',
      expected: '2.11.0',
      actual: '2.11.0',
      locator: "net.request('GET:api.example.test/list_two')",
    }),
  )
  await assert.rejects(
    expect(listTwo).toHaveHeader('x-missing', 'yes'),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveHeader',
      expected: 'yes',
      actual: null,
      locator: "net.request('GET:api.example.test/list_two')",
    }),
  )
  await net.restore()
})

test('toHaveQuery: query parameters with these values, the rest free', async () => {
  const net = await seeded()
  const { expect } = matchers()
  await send('GET', '/list_two?tab=all&cursor=page-2&n=20')
  const listTwo = net.request(LIST_TWO)

  await expect(listTwo).toHaveQuery({ tab: 'all', n: 20 })
  await expect(listTwo).not.toHaveQuery({ cursor: 'page-3' })
  await assert.rejects(
    expect(listTwo).toHaveQuery({ tab: 'mine' }),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveQuery',
      expected: "{ tab: 'mine' }",
      actual: '{"tab":"all","cursor":"page-2","n":"20"}',
      locator: "net.request('GET:api.example.test/list_two')",
    }),
  )
  await assert.rejects(
    expect(listTwo).not.toHaveQuery({ tab: 'all' }),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'not.toHaveQuery',
      expected: "{ tab: 'all' }",
      actual: '{"tab":"all","cursor":"page-2","n":"20"}',
      locator: "net.request('GET:api.example.test/list_two')",
    }),
  )
  await net.restore()
})

test('null in a query is a parameter that is not there at all: toHaveQuery holds on a request without it, fails on one with it, saying so, and .not as ever; requests({ query }) counts those without it (stage 2)', async () => {
  const net = await seeded()
  const { expect } = matchers()
  await send('GET', '/list_two?tab=all')
  const first = net.request(LIST_TWO)
  await expect(first).toHaveQuery({ tab: 'all', cursor: null })
  await expect(first).not.toHaveQuery({ tab: null })
  await send('GET', '/list_two?tab=all&cursor=')
  const second = net.request(LIST_TWO)

  // An empty cursor is a cursor: it is there
  await assert.rejects(expect(second).toHaveQuery({ cursor: null }), (error: unknown) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.match(
      error.message,
      /toHaveQuery\(\{ cursor: null \}\): got \{"tab":"all","cursor":""\}, with cursor, which should not be there after \d+ ms$/,
    )
    return true
  })
  await expect(second).not.toHaveQuery({ cursor: null })
  await expect(net.requests({ key: LIST_TWO, query: { cursor: null } })).toHaveLength(1)
  await expect(net.requests({ key: LIST_TWO, query: { tab: 'all' } })).toHaveLength(2)
  await net.restore()
})

test('toHaveLength and toHaveCount: how many requests match, since the step began', async () => {
  const net = await seeded()
  const { expect } = matchers()
  const actions = net.requests({ key: ITEMS, body: { action: 2 } })
  const locator = "net.requests({ key: 'PUT:api.example.test/item/*', body: { action: 2 } })"

  await expect(actions).toHaveLength(0)
  await assert.rejects(
    expect(actions).toHaveLength(1),
    (error: unknown) =>
      failure('ASSERTION_FAILED', {
        kind: 'not-found',
        matcher: 'toHaveLength',
        expected: 1,
        actual: 0,
        locator,
      })(error) &&
      (error as Error).message === `expect(${locator}).toHaveLength(1): got 0 after 50 ms`,
  )
  await assert.rejects(
    expect(actions).toHaveCount({ min: 1 }),
    failure('ASSERTION_FAILED', {
      kind: 'not-found',
      matcher: 'toHaveCount',
      expected: '{ min: 1 }',
      actual: 0,
      locator,
    }),
  )
  await send('PUT', '/item/1', { body: { action: 3 } })
  await send('PUT', '/item/1', { body: { action: 2 } })
  await send('PUT', '/item/2', { body: { action: 2 } })

  await expect(actions).toHaveLength(2)
  await expect(actions).not.toHaveLength(1)
  await expect(actions).toHaveCount({ min: 1 })
  await expect(actions).toHaveCount({ min: 2, max: 2 })
  await expect(actions).not.toHaveCount({ max: 1 })
  await assert.rejects(
    expect(actions).toHaveCount({ max: 1 }),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'toHaveCount',
      expected: '{ max: 1 }',
      actual: 2,
      locator,
    }),
  )
  await assert.rejects(
    expect(actions).not.toHaveLength(2),
    failure('ASSERTION_FAILED', {
      kind: 'mismatch',
      matcher: 'not.toHaveLength',
      expected: 2,
      actual: 2,
      locator,
    }),
  )
  // A count with no bound holds for any number: an assertion of nothing
  assert.throws(() => expect(actions).toHaveCount({}), failsWith('USAGE'))
  await net.restore()
})

test('a network matcher reads the log again until it holds: the request can come after it starts', async () => {
  const net = await seeded()
  const { expect } = matchers()

  const holds = expect(net.request(LIST_TWO)).toHaveStatus(200, { timeout: 2_000 })
  const counted = expect(net.requests({ key: LIST_TWO })).toHaveLength(1, { timeout: 2_000 })
  setTimeout(() => void send('GET', '/list_two'), 150)

  await holds
  await counted
  await net.restore()
})

test('expect.soft hands a network failure to the runner and goes on', async () => {
  const net = await seeded()
  const { expect, soft } = matchers()
  await send('GET', '/list_two')

  await expect.soft(net.request(LIST_TWO)).toHaveStatus(500)
  await expect.soft(net.requests({ key: LIST_TWO })).not.toHaveLength(1)
  await expect.soft(net.request(LIST_TWO)).toHaveStatus(200)

  assert.deepEqual(
    soft.map((error) => [error.code, (error.data as Tier0Failure).matcher]),
    [
      ['ASSERTION_FAILED', 'toHaveStatus'],
      ['ASSERTION_FAILED', 'not.toHaveLength'],
    ],
  )
  await net.restore()
})

test('a network matcher logs itself to the step under way as the case writes it, a failure with its Tier0Failure', async () => {
  const net = await seeded()
  const { expect, logged, soft } = matchers()
  await send('GET', '/list_two')

  await expect(net.request(LIST_TWO)).toHaveStatus(200)
  await expect.soft(net.requests({ key: LIST_TWO })).toHaveLength(2)

  assert.deepEqual(
    logged.map(({ code, error, tier0, soft }) => [code, error, tier0, soft]),
    [
      [`expect(net.request('${LIST_TWO}')).toHaveStatus(200)`, undefined, undefined, undefined],
      [
        `expect(net.requests({ key: '${LIST_TWO}' })).toHaveLength(2)`,
        soft[0],
        soft[0]!.data,
        true,
      ],
    ],
  )
  assert.ok(logged[1]!.ms >= TIMEOUT)
  await net.restore()
})

/** An event as an analytics SDK batches it: its properties a string that holds JSON */
const event = (name: string, properties: Record<string, unknown>) => ({
  event: name,
  properties: json(properties),
})

test('toHaveItem: one item of an array in the JSON bodies of the requests the filter matches, any of them, compared as toHaveJson compares', async () => {
  const net = await seeded()
  const { expect, logged } = matchers()
  await send('POST', '/events', {
    body: [
      event('list_shown', { tab: 'tab_one' }),
      event('item_opened', { tab: 'tab_one', position: 2 }),
    ],
  })
  await send('POST', '/events', { body: [event('list_shown', { tab: 'tab_two' })] })
  const [first] = await net.requests({ key: EVENTS }).read()
  const events = net.requests({ key: EVENTS })

  // In the request before the newest, its properties read as their JSON
  await expect(events).toHaveItem({ event: 'item_opened', properties: { position: 2 } })
  await expect(events).not.toHaveItem({ event: 'item_opened', properties: { position: 3 } })
  assert.deepEqual(logged[0]!.assertion, {
    matcher: 'toHaveItem',
    target: `net.requests({ key: '${EVENTS}' })`,
    expected: "{ event: 'item_opened', properties: { position: 2 } }",
    actual: json(event('item_opened', { tab: 'tab_one', position: 2 })),
    seq: first,
  })
  // An object's arrays, at any depth of objects
  await send('POST', '/events', {
    body: { app: 'demo', batch: { sent: 1, events: [event('item_opened', { tab: 'tab_three' })] } },
  })
  await expect(events).toHaveItem({ properties: { tab: 'tab_three' } })
  // A filter's body picks the requests first
  await expect(net.requests({ key: EVENTS, body: { app: 'demo' } })).not.toHaveItem({
    event: 'list_shown',
  })
  await net.restore()
})

test('toHaveItem reads the requests of the step, or of the case with since: net.since, and waits for an upload that comes after it starts', async () => {
  const net = await seeded()
  const { expect } = matchers()
  await send('POST', '/events', { body: [event('item_opened', { tab: 'tab_one' })] })
  await net.stepStarted()

  await assert.rejects(
    expect(net.requests({ key: EVENTS })).toHaveItem({ event: 'item_opened' }),
    failsWith('ASSERTION_FAILED'),
  )
  await expect(net.requests({ key: EVENTS, since: net.since })).toHaveItem({ event: 'item_opened' })

  const holds = expect(net.requests({ key: EVENTS })).toHaveItem(
    { event: 'list_shown', properties: { tab: 'tab_two' } },
    { timeout: 2_000 },
  )
  setTimeout(
    () => void send('POST', '/events', { body: [event('list_shown', { tab: 'tab_two' })] }),
    150,
  )
  await holds
  await net.restore()
})

test('toHaveItem fails saying what it read: nothing matched with no request, and .not fails too; with requests, the fields the expectation names of each item, the same once, the closest first', async () => {
  const net = await seeded()
  const { expect } = matchers()
  const events = net.requests({ key: EVENTS })
  const locator = `net.requests({ key: '${EVENTS}' })`
  const wanted = { event: 'item_opened', properties: { tab: 'tab_one' } }
  const expected = "{ event: 'item_opened', properties: { tab: 'tab_one' } }"

  await assert.rejects(
    expect(events).toHaveItem(wanted),
    (error: unknown) =>
      failure('ASSERTION_FAILED', {
        kind: 'not-found',
        matcher: 'toHaveItem',
        expected,
        actual: null,
        locator,
      })(error) &&
      (error as Error).message ===
        `expect(${locator}).toHaveItem(${expected}): nothing matched after 50 ms`,
  )
  await assert.rejects(
    expect(events).not.toHaveItem(wanted),
    failure('ASSERTION_FAILED', {
      kind: 'not-found',
      matcher: 'not.toHaveItem',
      expected,
      actual: null,
      locator,
    }),
  )

  await send('POST', '/events', {
    body: [
      event('list_shown', { tab: 'tab_two', position: 1 }),
      event('list_shown', { tab: 'tab_two', position: 2 }),
      event('item_opened', { tab: 'tab_two' }),
      { event: 'item_opened' },
    ],
  })
  await send('POST', '/events', { body: { note: 'no array' } })
  await expect(events).not.toHaveItem(wanted)
  const listed = [
    { event: 'item_opened', properties: { tab: 'tab_two' } },
    { event: 'item_opened' },
    { event: 'list_shown', properties: { tab: 'tab_two' } },
  ]
  await assert.rejects(
    expect(events).toHaveItem(wanted),
    (error: unknown) =>
      failure('ASSERTION_FAILED', {
        kind: 'mismatch',
        matcher: 'toHaveItem',
        expected,
        actual: json(listed),
        locator,
      })(error) &&
      (error as Error).message ===
        `expect(${locator}).toHaveItem(${expected}): got 4 items in 2 requests, none with these fields: ` +
          `${json(listed[0])}; ${json(listed[1])}; ${json(listed[2])} ×2 after 50 ms`,
  )

  await send('POST', '/events', { body: [event('item_opened', { tab: 'tab_one' })] })
  const seqs = await events.read()
  await assert.rejects(
    expect(events).not.toHaveItem(wanted),
    (error: unknown) =>
      failure('ASSERTION_FAILED', {
        kind: 'mismatch',
        matcher: 'not.toHaveItem',
        expected,
        actual: json(event('item_opened', { tab: 'tab_one' })),
        locator,
      })(error) &&
      (error as Error).message.endsWith(
        `: got ${json(event('item_opened', { tab: 'tab_one' }))} in request ${seqs.at(-1)} after 50 ms`,
      ),
  )
  await net.restore()
})

test('toHaveItem lists 20 items at most, each cut at 200 characters, and says how many more; requests with no array in them say so', async () => {
  const net = await seeded()
  const { expect } = matchers()
  const events = net.requests({ key: EVENTS })

  await send('POST', '/events', { body: { note: 'no array' } })
  await assert.rejects(expect(events).toHaveItem({ event: 'item_opened' }), (error: unknown) => {
    assert.ok(error instanceof TurtleError, String(error))
    assert.equal((error.data as Tier0Failure).kind, 'mismatch')
    assert.equal((error.data as Tier0Failure).actual, '[]')
    assert.match(
      error.message,
      /: got 1 request, with no array's items in its JSON body after 50 ms$/,
    )
    return true
  })

  const many = Array.from({ length: 25 }, (_, i) => ({
    event: `list_shown_${i}`,
    tab: 'x'.repeat(300),
  }))
  await send('POST', '/events', { body: many })
  await assert.rejects(
    expect(events).toHaveItem({ event: 'item_opened', tab: 'tab_one' }),
    (error: unknown) => {
      assert.ok(error instanceof TurtleError, String(error))
      const actual = JSON.parse(String((error.data as Tier0Failure).actual)) as unknown[]
      assert.equal(actual.length, 20)
      assert.deepEqual(actual[0], many[0])
      const listing = error.message.split(', none with these fields: ')[1]!
      const entries = listing.split('; ')
      assert.equal(entries.length, 21)
      assert.ok(
        entries.slice(0, 20).every((entry) => entry.length <= 200),
        listing,
      )
      assert.ok(entries[0]!.endsWith('…'))
      assert.match(entries[20]!, /^and 5 more after 50 ms$/)
      return true
    },
  )
  await net.restore()
})

test('expect.soft hands a failure of toHaveItem to the runner and goes on', async () => {
  const net = await seeded()
  const { expect, soft } = matchers()
  await send('POST', '/events', { body: [event('list_shown', { tab: 'tab_one' })] })

  await expect.soft(net.requests({ key: EVENTS })).toHaveItem({ event: 'item_opened' })
  await expect.soft(net.requests({ key: EVENTS })).toHaveItem({ event: 'list_shown' })

  assert.deepEqual(
    soft.map((error) => [error.code, (error.data as Tier0Failure).matcher]),
    [['ASSERTION_FAILED', 'toHaveItem']],
  )
  await net.restore()
})

test('toHaveItem reads each request once in a call, however many times it reads the log', async () => {
  const { expect } = matchers()
  const reads: number[] = []
  const exchange = (seq: number) =>
    ({
      seq,
      request: { body: [{ event: `list_shown_${seq}` }], body_encoding: 'json' },
    }) as unknown as Exchange
  let logReads = 0
  const requests = new NetRequests(
    { key: EVENTS },
    async (seq) => {
      reads.push(seq)
      return exchange(seq)
    },
    async () => (++logReads < 3 ? [1] : [1, 2]),
  )

  await assert.rejects(
    expect(requests).toHaveItem({ event: 'item_opened' }, { timeout: 400 }),
    failsWith('ASSERTION_FAILED'),
  )
  assert.ok(logReads >= 4, `${logReads} reads of the log`)
  assert.deepEqual(reads, [1, 2])
})
