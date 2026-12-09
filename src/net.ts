// net (A§4.6, §6.5): a thin client of a running tunnel's admin API. A case gets it as its net
// fixture, with the scenario of its md applied; a session applies a case's scenario with it for
// the agent translating the case. turtle connects to a tunnel and never starts one. What a case or
// a session does to the rules is undone as it ends: each key it touched gets back the rule it had,
// or none, so that a run inside a session leaves the session's rules in place, and a person's.
// tunnel-use exports no client of a tunnel in another process yet (B§5.6), hence fetch.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { networkFile } from './case/load.ts'
import type { NetConfig } from './config.ts'
import { type Adb, reverseOf } from './engine/android.ts'
import { PROXY_KEY } from './engine/ios-net.ts'
import { TurtleError } from './errors.ts'
import { type Redaction, redaction } from './redact.ts'
import { listSessions, type Session } from './session/state.ts'

type BodyEncoding = 'json' | 'text' | 'base64' | null

/** A request in tunnel's log and its answer, as GET /requests/{seq} has it, redacted: what turtle
 *  reads. A header or a key of a JSON body that redact.ts takes for sensitive reads [REDACTED] */
export interface Exchange {
  seq: number
  request: {
    method: string
    host: string
    path: string
    query: Record<string, string>
    /** The path and the query */
    url: string
    /** By their names in lower case */
    headers: Record<string, string>
    /** The value itself when body_encoding is json */
    body: unknown
    body_encoding: BodyEncoding
  }
  /** null for a tunnel nobody decrypted */
  response: {
    status: number
    headers: Record<string, string>
    body: unknown
    body_encoding: BodyEncoding
  } | null
  /** The key of the rule that answered, null when the global mode did */
  matched_by: string | null
  mode: string | null
  unmatched: boolean
}

/** A rule as GET /mocks lists it, every field of it, which POST /mocks/apply takes back as it is */
export type Rule = { key: string } & Record<string, unknown>

/** The rules a case or a session touched, by key, as they were before it did: null for none */
export type Touched = Record<string, Rule | null>

export interface RequestFilter {
  /** A rule key, METHOD:[host]/path, which `*` in the host and the path widen: one without a host
   *  matches every host's */
  key?: string
  host?: string
  /** Only the requests nothing answered: no rule, and no recording under replay */
  unmatched?: boolean
  /** Only the requests logged after this seq: by default the step's start, or the case's before
   *  its first step. net.since is the case's */
  since?: number
  /** Fields of the JSON body, at any depth, compared as toHaveJson compares them: a field that
   *  holds JSON in a string by its content, where this has an object or an array */
  body?: Record<string, unknown>
  /** Query parameters with these values; the rest of the query is free. null is a parameter that
   *  is not there at all (stage 2) */
  query?: Record<string, string | number | boolean | null>
}

export interface WaitOptions {
  /** In ms, 10 s by default as tunnel's */
  timeout?: number
  count?: number
  since?: number
}

export type FaultKind = 'hang' | 'garbage' | 'close' | 'delay' | 'status'

export interface FaultOptions {
  /** hang: how long the request is held before a 504, an hour by default; delay: how long the
   *  answer waits */
  ms?: number
  /** status: the status to answer with, and the JSON body, {} by default */
  status?: number
  body?: object
}

/** net.request(): one request of the log, read afresh on each read. A key's is the newest it
 *  matches since the step began, so that a matcher waits on the last thing the App sent, as a
 *  screen matcher waits on the screen: of a request sent twice, as two taps on + send a PUT of
 *  quantity 2 and then one of quantity 3, the second is the one checked. requests() with a body or
 *  query filter picks out a request by what it holds; a seq names one */
export class NetRequest {
  readonly target: string | number
  readonly read: () => Promise<Exchange | null>

  constructor(target: string | number, read: () => Promise<Exchange | null>) {
    this.target = target
    this.read = read
  }
}

/** net.requests(): the seqs of the requests that match, oldest first, read afresh on each read;
 *  and one of them by its seq, as net.request(seq) reads it, for toHaveItem */
export class NetRequests {
  readonly filter: RequestFilter
  readonly exchange: (seq: number) => Promise<Exchange | null>
  readonly read: () => Promise<number[]>

  constructor(
    filter: RequestFilter,
    exchange: (seq: number) => Promise<Exchange | null>,
    read: () => Promise<number[]>,
  ) {
    this.filter = filter
    this.exchange = exchange
    this.read = read
  }
}

/** What a case does on the network (A§6.5): its net fixture */
export interface Net {
  /** Where tunnel's admin API answers */
  readonly adminUrl: string
  /** The last seq of tunnel's log as the case started: { since: net.since } is the whole case */
  readonly since: number
  /** Applies a scenario file, relative to turtle.config.ts as network: is. Each rule it names is
   *  the file's, whole: no field a fault or an earlier scenario set on its key stays. Its rules are
   *  the case's till it ends, and every script starts over. Resolves with their keys */
  apply(file: string): Promise<string[]>
  /** Waits for the requests a key matches, instead of a sleep; the seqs of those that came. Not as
   *  many as `count` in time is ASSERTION_FAILED */
  wait(key: string, opts?: WaitOptions): Promise<number[]>
  /** The request expect() checks with toHaveStatus, toHaveJson, toHaveHeader, toHaveQuery */
  request(target: string | number): NetRequest
  /** The requests expect() counts with toHaveLength and toHaveCount, and looks into with
   *  toHaveItem */
  requests(filter?: RequestFilter): NetRequests
  /** Makes an endpoint go wrong in this one way, in place of a fault before it: otherwise the key
   *  answers as it did before, by its own rule, a wider one or the mode. The rule is the case's */
  fault(key: string, kind: FaultKind, opts?: FaultOptions): Promise<void>
  /** Puts the key back as it was before the case's first fault on it: the scenario's rule, whole,
   *  or what answered it then. A key the case made no fault on since it was applied is USAGE */
  unfault(key: string): Promise<void>
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'

/** What tunnel said of a call it refused: its detail, or each issue of a 422 as where: what */
function detail(answer: unknown): string {
  const said = (answer as { detail?: unknown } | null)?.detail
  if (!Array.isArray(said)) return String(said ?? answer)
  return (said as { loc: unknown[]; msg: string }[])
    .map(({ loc, msg }) => `${loc.slice(1).join('.')}: ${msg}`)
    .join('; ')
}

/** One request to the admin API, and its answer as text. A tunnel that does not answer is
 *  TUNNEL_UNREACHABLE */
async function ask(
  adminUrl: string,
  method: Method,
  path: string,
  body?: unknown,
): Promise<{ status: number; ok: boolean; text: string }> {
  let response: Response
  try {
    response = await fetch(`${adminUrl}/__admin__${path}`, {
      method,
      ...(body !== undefined && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    })
  } catch (error) {
    const { cause } = error as { cause?: Error }
    throw new TurtleError('TUNNEL_UNREACHABLE', `no tunnel answers at ${adminUrl}`, {
      hint:
        'turtle connects to a running tunnel and never starts one: start it (npx tunnel serve ' +
        '--background), or point net.adminUrl in turtle.config.ts at the one running',
      data: { adminUrl, error: cause?.message ?? String(error) },
    })
  }
  return { status: response.status, ok: response.ok, text: await response.text() }
}

/** Something answers at adminUrl, and not as tunnel's admin port does: its proxy port, another
 *  server, or the admin port with a path after it */
function notTunnel(adminUrl: string, said: string): TurtleError {
  return new TurtleError('TUNNEL_UNREACHABLE', `${adminUrl} is not tunnel's admin port: ${said}`, {
    hint:
      "net.adminUrl in turtle.config.ts is tunnel's admin port and nothing after it, as " +
      'http://127.0.0.1:8000: npx tunnel status shows it as the panel',
    data: { adminUrl },
  })
}

/** One call of the admin API, and its JSON. A 404 is a path the API does not have, where adminUrl
 *  is not its port, save where the caller says it means `gone`, which resolves with null: a seq
 *  gone from the log, a rule deleted already. A call tunnel refuses is USAGE, in its words */
async function call<T>(
  adminUrl: string,
  method: Method,
  path: string,
  body?: unknown,
  { gone = false } = {},
): Promise<T> {
  const { status, ok, text } = await ask(adminUrl, method, path, body)
  if (status === 404) {
    if (gone) return null as T
    throw notTunnel(adminUrl, `it has no ${method} /__admin__${path.replace(/\?.*/, '')}`)
  }
  let answer: unknown = null
  try {
    answer = text === '' ? null : JSON.parse(text)
  } catch {
    // A refusal in words, as a tunnel's error page has it: those words are what it says
    if (ok) throw notTunnel(adminUrl, `it answered ${method} ${path} with what is not JSON`)
    answer = text.trim()
  }
  if (!ok) {
    throw new TurtleError('USAGE', `tunnel refused ${method} ${path}: ${detail(answer)}`)
  }
  return answer as T
}

/** The last seq tunnel handed out: a request logged from now on has a higher one */
export async function lastSeq(adminUrl: string): Promise<number> {
  return (await call<{ last_seq: number }>(adminUrl, 'GET', '/requests?last=1')).last_seq
}

/** Whether tunnel decrypted an HTTPS request after `since`: one it read and answered, which only
 *  a client that trusts its CA sends (ca-management) */
export async function decryptedSince(adminUrl: string, since: number): Promise<boolean> {
  const path = `/requests?each=1&since=${since}`
  const { requests } = await call<{ requests: Row[] }>(adminUrl, 'GET', path)
  return requests.some(({ kind, scheme }) => kind === 'http' && scheme === 'https')
}

/** The last handshake a client refused on the tunnel at adminUrl, of the rows `of` keeps, where
 *  tunnel decrypted no HTTPS of them after it (tunnel's tls_failed rows, ca-management): one the
 *  client ended with an alert of the certificate (a Pixel 8's: alert certificate unknown). A
 *  failure no such alert ended, plain HTTP to a decrypted port or protocol_version say, is not one.
 *  None where its log cannot be read */
export async function lastRefusal(
  adminUrl: string,
  of: (row: Row) => boolean,
): Promise<Row | undefined> {
  try {
    const { requests } = await call<{ requests: Row[] }>(adminUrl, 'GET', '/requests?each=1')
    for (const row of requests.filter(of).toReversed()) {
      if (row.kind === 'http' && row.scheme === 'https') return undefined
      if (
        row.kind === 'tls_failed' &&
        (!row.error || /alert.*(certificate|unknown ca)/i.test(row.error))
      )
        return row
    }
  } catch {
    // No log to read is no refusal to tell of
  }
  return undefined
}

async function rulesNow(adminUrl: string): Promise<Rule[]> {
  return (await call<{ mocks: Rule[] }>(adminUrl, 'GET', '/mocks')).mocks
}

/** Puts the rules back as they were: a key that had a rule gets it back, whole, and one that had
 *  none loses the rule it has, if it still has one */
export async function restoreRules(adminUrl: string, touched: Touched): Promise<void> {
  const back = Object.values(touched).filter((rule) => rule !== null)
  if (back.length > 0) await call(adminUrl, 'POST', '/mocks/apply', { mocks: back })
  for (const [key, rule] of Object.entries(touched)) {
    if (rule === null) {
      await call(adminUrl, 'DELETE', `/mocks?${new URLSearchParams({ key })}`, undefined, {
        gone: true,
      })
    }
  }
}

/** Whether a health answer is tunnel's: JSON with status ok */
function healthy(text: string): boolean {
  try {
    return (JSON.parse(text) as { status?: unknown } | null)?.status === 'ok'
  } catch {
    return false
  }
}

/** What GET /health says of a tunnel, as far as turtle reads it */
export interface Health {
  version: string
  /** The session it answers from under replay, unless turtle.config.ts names another */
  session: string
  proxy: { port: number; lan_ips: string[] }
  /** Of its CA, SHA-256 as AB:CD:… */
  ca_fingerprint: string
}

/** The tunnel's health, which says whether it is a tunnel that answers: anything else at adminUrl,
 *  or nothing, is TUNNEL_UNREACHABLE */
export async function tunnelHealth(adminUrl: string): Promise<Health> {
  const { status, text } = await ask(adminUrl, 'GET', '/health')
  if (status !== 200 || !healthy(text)) {
    throw notTunnel(adminUrl, `GET /__admin__/health answers ${status}: ${text.slice(0, 200)}`)
  }
  return JSON.parse(text) as Health
}

/** The sessions the tunnel has recordings in, and how many each holds */
export async function tunnelSessions(adminUrl: string): Promise<Record<string, number>> {
  return (await call<{ sessions: Record<string, number> }>(adminUrl, 'GET', '/sessions')).sessions
}

/** The admin port of the tunnel a device's requests go through: its own in net.devices, else
 *  adminUrl's. The one place the table is read: a case's net, a session's, the run's setup and
 *  doctor go by it (stage 2) */
export function tunnelFor(net: Exclude<NetConfig, false>, device: string): string {
  return net.devices?.[device] ?? net.adminUrl
}

/** The name of a device's instance: its id, each character a name of tunnel's cannot hold made _,
 *  as tunnel names a directory by it */
function instanceName(device: string): string {
  const name = device.replace(/[^A-Za-z0-9._-]/g, '_')
  return name === '.' || name === '..' ? '_' : name
}

/** The tunnel-use whose tunnel opens an instance of itself for each device: before it, the
 *  devices share the project's (per-device-tunnel) */
export const INSTANCES_SINCE = '3.3.0'

/** An instance of the project's tunnel as it lists it: its admin URL, or, one that did not start,
 *  none and why */
export type Instance = { adminUrl: string; error?: undefined } | { adminUrl: null; error: string }

/** The instance of the project's tunnel each device has, as doctor reads it, making none: by the
 *  device's id, a device that has none not among them. null where the tunnel opens none, a
 *  tunnel-use before INSTANCES_SINCE (per-device-tunnel) */
export async function instancesOf(
  adminUrl: string,
  devices: readonly string[],
): Promise<Map<string, Instance> | null> {
  const listed = await call<{
    instances: { name: string; admin_url: string | null; error?: string }[]
  } | null>(adminUrl, 'GET', '/instances', undefined, { gone: true })
  if (listed === null) return null
  const found = new Map<string, Instance>()
  for (const device of devices) {
    const row = listed.instances.find(({ name }) => name === instanceName(device))
    if (row === undefined) continue
    found.set(
      device,
      row.admin_url === null
        ? { adminUrl: null, error: row.error ?? 'it did not start' }
        : { adminUrl: row.admin_url },
    )
  }
  return found
}

/** A device with an instance of the project's tunnel: an Android device, and an iOS simulator,
 *  whose App turtle hands its instance's proxy at each launch (ios-net-simulator). Not a real iOS
 *  device, whose Wi-Fi proxy a person sets, at the project's tunnel */
export function ownsInstance({ platform, type }: { platform?: string; type?: string }): boolean {
  return platform === 'android' || (platform === 'ios' && type === 'simulator')
}

/**
 * The admin port of the tunnel a device's requests go through (per-device-tunnel): its own in
 * net.devices; adminUrl's for a device that has none (ownsInstance); else the instance adminUrl's
 * tunnel opens for it, named for its id, which tunnel
 * makes the first time, a copy of its settings and rules, and finds after. `sync` makes one there
 * is that copy again. A tunnel that opens none, a tunnel-use before instances, answers 404:
 * adminUrl's then, for every device, as before
 */
export async function deviceTunnel(
  net: Exclude<NetConfig, false>,
  /** By its id alone, a device turtle run takes: an Android device or an iOS simulator */
  device: string | { id: string; platform?: string; type?: string },
  { sync = false }: { sync?: boolean } = {},
): Promise<string> {
  const id = typeof device === 'string' ? device : device.id
  const own = net.devices?.[id]
  if (own !== undefined) return own
  if (typeof device !== 'string' && !ownsInstance(device)) return net.adminUrl
  const body = { name: instanceName(id), ...(sync && { sync }) }
  const instance = await call<{ admin_url: string } | null>(
    net.adminUrl,
    'POST',
    '/instances',
    body,
    { gone: true },
  )
  return instance?.admin_url ?? net.adminUrl
}

/** The tunnels the devices go through, each once: a tunnel of a device that is off is none of them.
 *  With no devices given, every tunnel turtle.config.ts names; with none online, adminUrl's */
export function tunnelsOf(net: Exclude<NetConfig, false>, devices?: readonly string[]): string[] {
  const urls =
    devices === undefined
      ? [net.adminUrl, ...Object.values(net.devices ?? {})]
      : devices.length === 0
        ? [net.adminUrl]
        : devices.map((device) => tunnelFor(net, device))
  return [...new Set(urls)]
}

/** A device whose tunnel is its instance of the project's, its proxy still on the project's
 *  tunnel's port, as before it had one: its requests go to the project's tunnel, past what turtle
 *  reads. DEVICE_NOT_READY, which device prepare puts right; a proxy wrong otherwise, doctor says.
 *  adb, or a tunnel, that fails here stops nothing: what fails after says so (per-device-tunnel) */
export async function assertProxyOnOwn(
  adb: Adb,
  serial: string,
  id: string,
  net: Exclude<NetConfig, false>,
  adminUrl: string,
): Promise<void> {
  if (net.devices?.[id] !== undefined || adminUrl === net.adminUrl) return
  const [set, project] = await Promise.all([
    adb(['-s', serial, 'shell', 'settings', 'get', 'global', 'http_proxy']).then(
      (out) => String(out).trim(),
      () => '',
    ),
    tunnelHealth(net.adminUrl).then(
      ({ proxy }) => proxy.port,
      () => undefined,
    ),
  ])
  if (project === undefined) return
  // The port its requests reach: for 127.0.0.1, the one adb reverse forwards it to, where it does
  // (device-proxy-keep-restore)
  const port = Number(set.split(':').at(-1))
  const forwarded = /^(127\.0\.0\.1|localhost):/.test(set)
    ? await reverseOf(adb, serial, port)
    : null
  if ((forwarded ?? port) !== project) return
  throw new TurtleError(
    'DEVICE_NOT_READY',
    `${serial}'s proxy is ${set}, the project's tunnel's port: its requests go there, past its ` +
      `own tunnel, ${adminUrl}, which turtle reads`,
    {
      hint: `npx turtle device prepare --device ${id} points it at its own tunnel`,
      data: { device: id, serial, proxy: set, adminUrl },
    },
  )
}

/** A session whose rules on its device's tunnel a sync would take away: open, on the tunnel it
 *  reached, and a person's or an agent's, not an agent.act's within a case. One with no network,
 *  or a case's a run left open, has none (per-device-tunnel) */
export function holdsRules(session: Session): boolean {
  return session.closedAt === null && session.network !== null && session.executor === undefined
}

/** Playwright run alone, whose devices turtle cannot tell: each instance adminUrl's tunnel has
 *  opened made the project's tunnel again, as turtle run makes its devices', but those of `held`'s
 *  devices, whose sessions' rules stay. Their admin URLs, to set to replay as the rest; none where
 *  the tunnel opens no instances, and not one that did not start, which a case asks for again
 *  (per-device-tunnel) */
export async function syncInstances(adminUrl: string, held: readonly string[]): Promise<string[]> {
  const listed = await call<{
    instances: { name: string; admin_url: string | null }[]
  } | null>(adminUrl, 'GET', '/instances', undefined, { gone: true })
  if (listed === null) return []
  const keep = new Set(held.map(instanceName))
  const urls: string[] = []
  for (const { name, admin_url } of listed.instances) {
    if (admin_url === null) continue
    if (!keep.has(name)) await call(adminUrl, 'POST', '/instances', { name, sync: true })
    urls.push(admin_url)
  }
  return urls
}

/** Refuses a tunnel that two devices would use at once (per-device-tunnel): its rules, its state
 *  and its log of requests are one, and each device's cases or session would get the other's.
 *  `devices` are the run's, which --workers above 1 runs at once, or the one a session opens on;
 *  each of them is refused as well where a session of this directory is open on another device
 *  through its tunnel. Each device's tunnel is deviceTunnel's, its instance where the project's tunnel
 *  opens them, which it makes then, and asked for only where there is another device to compare.
 *  The devices turtle run takes are given, Android's and iOS simulators', and the sessions read
 *  but a real iOS device's, which goes through the project's tunnel (ownsInstance) */
export async function assertOwnTunnels(
  net: NetConfig,
  devices: readonly string[],
  { cwd, workers = 1 }: { cwd: string; workers?: number },
): Promise<void> {
  if (net === false) return
  const own = 'a tunnel of its own in net.devices of turtle.config.ts'
  // The project's tunnel, which a tunnel-use before instances has its devices share
  const upgrade = (device: string, adminUrl: string) =>
    adminUrl === net.adminUrl && net.devices?.[device] === undefined
      ? `, or upgrade tunnel-use to ${INSTANCES_SINCE} or later, whose tunnel opens one for each device`
      : ''
  const tunnels = new Map<string, string | undefined>()
  // A tunnel that does not answer has nothing to compare: what the run or the session does with
  // it says so, a session with no scenario opening with no network
  const tunnelOfDevice = async (device: string): Promise<string | undefined> => {
    if (tunnels.has(device)) return tunnels.get(device)
    const adminUrl = await deviceTunnel(net, device).catch((error: unknown) => {
      if (error instanceof TurtleError && error.code === 'TUNNEL_UNREACHABLE') return undefined
      throw error
    })
    tunnels.set(device, adminUrl)
    return adminUrl
  }
  if (workers > 1 && devices.length > 1) {
    const seen = new Map<string, string>()
    for (const device of devices) {
      const adminUrl = await tunnelOfDevice(device)
      if (adminUrl === undefined) continue
      const other = seen.get(adminUrl)
      if (other !== undefined && other !== device) {
        throw new TurtleError(
          'CONFIG_INVALID',
          `--workers ${workers} runs ${other} and ${device} at once, through one tunnel, ` +
            `${adminUrl}: each would get the other's rules, state and requests`,
          {
            hint: `Give one of them ${own}${upgrade(device, adminUrl)}, or run with --workers 1`,
            data: { devices: [other, device], adminUrl },
          },
        )
      }
      seen.set(adminUrl, device)
    }
  }
  const open = listSessions(cwd).filter(
    (session) => session.closedAt === null && ownsInstance(session.device),
  )
  for (const device of devices) {
    const elsewhere = open.filter(({ device: on }) => on.id !== device)
    if (elsewhere.length === 0) continue
    const adminUrl = await tunnelOfDevice(device)
    if (adminUrl === undefined) continue
    const session = elsewhere.find(({ network }) => network?.adminUrl === adminUrl)
    if (session === undefined) continue
    const { id, device: on } = session
    throw new TurtleError(
      'CONFIG_INVALID',
      `session ${id} is open on ${on.id}, through the tunnel ${adminUrl} that ${device} goes ` +
        "through too: each would get the other's rules, state and requests",
      {
        hint: `Close it first, turtle session close -s ${id}, or give one of the devices ${own}${upgrade(device, adminUrl)}`,
        data: { session: id, devices: [on.id, device], adminUrl },
      },
    )
  }
}

/** The launch argument that has the App on an iOS simulator send its requests through the
 *  simulator's own tunnel, its instance (deviceTunnel), whose proxy the simulator reaches on this
 *  Mac: -TurtleProxy 127.0.0.1:<port>, which iOS puts in the App's UserDefaults, where the App's
 *  test build reads it (docs/app-test-build.md). None without a tunnel (ios-net-simulator) */
export async function proxyArguments(net: NetConfig, udid: string): Promise<string[]> {
  if (net === false) return []
  const adminUrl = await deviceTunnel(net, { id: udid, platform: 'ios', type: 'simulator' })
  const { proxy } = await tunnelHealth(adminUrl)
  return [PROXY_ARGUMENT, `127.0.0.1:${proxy.port}`]
}

/** The launch argument's name, -TurtleProxy, which the App reads as TurtleProxy */
export const PROXY_ARGUMENT = `-${PROXY_KEY}`

/** The run's settings, once before its cases: tunnel answers from the recordings, of the session
 *  turtle.config.ts names. Its health first, which says whether it is a tunnel that answers */
export async function prepareTunnel({
  adminUrl,
  session,
}: Exclude<NetConfig, false>): Promise<void> {
  await tunnelHealth(adminUrl)
  await call(adminUrl, 'PATCH', '/config', {
    default_mode: 'replay',
    ...(session !== undefined && { session }),
  })
}

/** A file a scenario names, which its author wrote: one that cannot be read is theirs to fix */
function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    throw new TurtleError('USAGE', `cannot read ${path}`, {
      hint: "A scenario's json_file and script_file are relative to the scenario file",
    })
  }
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readText(path))
  } catch (error) {
    if (error instanceof TurtleError) throw error
    throw new TurtleError('USAGE', `${path} is not JSON: ${(error as Error).message}`)
  }
}

/** A scenario file as apply() reads it, which throws its problem: what a session's scenario call
 *  checks before it puts any rule back (iter-2) */
export function loadScenario(root: string, file: string): object {
  return readScenario(networkFile(root, file))
}

/** A scenario as tunnel's API takes it: the json_file and script_file of its mocks, relative to it,
 *  read into json_response and script, since tunnel reads no file of anyone's. Rules and nothing
 *  else: replace would clear the rules of the session and of a person, and config set the mode of
 *  the whole run, which is turtle.config.ts's */
function readScenario(file: string): object {
  const scenario = readJson(file) as {
    mocks?: Record<string, unknown>[]
    replace?: unknown
    config?: unknown
  }
  if (scenario.replace === true || (scenario.config ?? null) !== null) {
    throw new TurtleError('USAGE', `${file}: a scenario a case applies holds rules, and no more`, {
      hint:
        'Take out replace, which would clear every other rule, and config: turtle.config.ts sets ' +
        'the mode and the session of the run',
    })
  }
  const at = (name: string) => resolve(dirname(file), name)
  const mocks = (scenario.mocks ?? []).map(({ json_file, script_file, ...mock }) => ({
    ...mock,
    ...(typeof json_file === 'string' && { json_response: readJson(at(json_file)) }),
    ...(typeof script_file === 'string' && { script: readText(at(script_file)) }),
  }))
  return { ...scenario, mocks }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A string's JSON, or undefined for a string that holds none */
function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Whether `actual` has what `expected` has: an object's fields, at every depth, as many as it
 *  names; an array's elements one by one, every one; any other value equal. Where `expected` has
 *  an object or an array and `actual` a string, the string's JSON, as an App's analytics SDK sends
 *  an event's properties: none for a string that holds none */
export function matchesPartly(expected: unknown, actual: unknown): boolean {
  if (typeof expected === 'object' && expected !== null && typeof actual === 'string') {
    const parsed = parsedJson(actual)
    return parsed !== undefined && matchesPartly(expected, parsed)
  }
  if (Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((item, i) => matchesPartly(item, actual[i]))
    )
  }
  if (isObject(expected)) {
    return (
      isObject(actual) &&
      Object.entries(expected).every(
        ([key, value]) => Object.hasOwn(actual, key) && matchesPartly(value, actual[key]),
      )
    )
  }
  return expected === actual
}

/** The items of a JSON body, as toHaveItem looks for one: an array's elements; an object's, those
 *  of the arrays in its fields, at any depth of objects. Nothing within an item, nor in a string */
export function itemsOf(body: unknown): unknown[] {
  if (Array.isArray(body)) return body
  if (isObject(body)) return Object.values(body).flatMap(itemsOf)
  return []
}

/** What a failure shows of `actual` against `expected`: the fields `expected` names that it has, at
 *  every depth, a string that holds JSON read as it where `expected` has an object or an array;
 *  where `expected` has anything else, the value as it is */
export function fieldsNamed(expected: unknown, actual: unknown): unknown {
  if (typeof expected !== 'object' || expected === null) return actual
  const value = typeof actual === 'string' ? (parsedJson(actual) ?? actual) : actual
  if (!isObject(expected) || !isObject(value)) return value
  return Object.fromEntries(
    Object.entries(expected)
      .filter(([key]) => Object.hasOwn(value, key))
      .map(([key, wanted]) => [key, fieldsNamed(wanted, value[key])]),
  )
}

/** Whether a query has these parameters, a value as text, which is how the log keeps them */
export const hasQuery = (query: Record<string, string>, wanted: RequestFilter['query'] = {}) =>
  Object.entries(wanted).every(([name, value]) =>
    value === null ? !Object.hasOwn(query, name) : query[name] === String(value),
  )

const usage = (message: string) => new TurtleError('USAGE', message)

/** The fields of the rule a fault sets: those of its kind, and no others */
function faultFields(kind: FaultKind, { ms, status, body = {} }: FaultOptions): object {
  switch (kind) {
    case 'hang':
      return { fault: 'hang', ...(ms !== undefined && { fault_seconds: ms / 1000 }) }
    case 'garbage':
    case 'close':
      return { fault: kind }
    case 'delay':
      if (ms === undefined) throw usage("fault 'delay' takes { ms }: how long the answer waits")
      return { response_delay: ms / 1000 }
    case 'status':
      if (status === undefined) throw usage("fault 'status' takes { status }, and a JSON body")
      return { mode: 'json', status_code: status, json_response: body }
    default:
      throw usage(`no fault ${String(kind)}: hang, garbage, close, delay or status`)
  }
}

/** A rule key as tunnel spells it, which its rules are listed by: the method in capitals, the host
 *  in small letters, a `*` host left off, a port without leading zeros. One that does not read
 *  stays as written, for tunnel to refuse */
export function canonicalKey(key: string): string {
  const match = /^([A-Za-z]+):([^/]*)(\/.*)$/.exec(key)
  if (match === null) return key
  const [, method, authority, path] = match as unknown as [string, string, string, string]
  const port = /^(.*):(\d+)$/.exec(authority)
  const host = (port === null ? authority : port[1]!).toLowerCase()
  const at = port === null ? '' : `:${Number(port[2])}`
  return `${method.toUpperCase()}:${host === '*' ? '' : host}${at}${path}`
}

/** A rule key's parts, as tunnel reads them: a host of `*` is none, any host's */
function keyParts(key: string): { method: string; host: string; path: string } | undefined {
  const match = /^([^:]+):([^/]*)(\/.*)$/.exec(key)
  if (match === null) return undefined
  const [, method, host, path] = match as unknown as [string, string, string, string]
  return { method: method.toUpperCase(), host: host === '*' ? '' : host.toLowerCase(), path }
}

/** tunnel's wildcard, `*`, which crosses `/`; a pattern without one is literal */
const globMatches = (pattern: string, value: string) =>
  pattern.includes('*')
    ? new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`, 's').test(value)
    : pattern === value

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The rule that answers a key's requests, of the rules but its own, as tunnel picks one: the
 *  path exact over a wildcard one, then a host exact over a wildcard host over none, then the
 *  longer key. A key with `*` in it is taken as written, a request's path */
function answering(key: string, rules: Rule[]): Rule | undefined {
  const wanted = keyParts(key)
  if (wanted === undefined) return undefined
  const rank = ({ host, path, key }: { host: string; path: string; key: string }) => [
    path.includes('*') ? 0 : 1,
    host === '' ? 0 : host.includes('*') ? 1 : 2,
    [...key].length,
  ]
  let best: { rule: Rule; rank: number[] } | undefined
  for (const rule of rules) {
    const parts = keyParts(rule.key)
    if (parts === undefined || rule.key === key || rule.enabled === false) continue
    if (parts.method !== wanted.method) continue
    if (parts.host !== '' && !globMatches(parts.host, wanted.host)) continue
    if (!globMatches(parts.path, wanted.path)) continue
    const now = rank({ ...parts, key: rule.key })
    if (best === undefined || outranks(now, best.rank)) best = { rule, rank: now }
  }
  return best?.rule
}

/** a > b at the first place they differ */
function outranks(a: number[], b: number[]): boolean {
  const at = a.findIndex((n, i) => n !== b[i])
  return at !== -1 && a[at]! > b[at]!
}

/** A row of GET /requests?each=1, as far as turtle reads it */
export interface Row {
  seq: number
  query: Record<string, string>
  /** As tunnel logged it, its local time without a zone */
  time?: string
  method?: string
  host?: string
  path?: string
  /** null while no answer came */
  status?: number | null
  /** The key of the rule that answered, null when the global mode did */
  matched_by?: string | null
  mode?: string | null
  /** http for a request tunnel read and answered, connect for a tunnel it did not decrypt,
   *  tls_failed for a handshake that failed, most often the client refusing tunnel's certificate */
  kind?: string
  scheme?: string
  /** What OpenSSL said of a tls_failed row */
  error?: string | null
  /** The address the request came from */
  client?: string
}

/** The net of a case, or of a session opened on one */
export class CaseNet implements Net {
  readonly adminUrl: string
  readonly since: number
  /** What restore() puts back */
  readonly touched: Touched = {}
  /** Each key's rule as it was before the first fault on it, which the next fault starts from */
  readonly faulted: Touched
  readonly #redact: readonly string[]
  readonly #root: string
  /** The last seq as the step running now started: request() and requests() count from there */
  #stepSince: number
  /** By the headers tunnel redacts, which it is asked for once */
  #redaction: Promise<Redaction> | undefined

  /** `faulted`: a session's, whose faults outlive the net of one call; `redact`: net.redact's
   *  names */
  constructor(
    adminUrl: string,
    root: string,
    since: number,
    { faulted = {}, redact = [] }: { faulted?: Touched; redact?: readonly string[] } = {},
  ) {
    this.adminUrl = adminUrl
    this.faulted = { ...faulted }
    this.#redact = redact
    this.#root = root
    this.since = since
    this.#stepSince = since
  }

  /** As each step starts: what the step's requests come after */
  async stepStarted(): Promise<void> {
    this.#stepSince = await lastSeq(this.adminUrl)
  }

  async apply(file: string): Promise<string[]> {
    const scenario = readScenario(networkFile(this.#root, file))
    const before = await rulesNow(this.adminUrl)
    const put = () => call<{ applied: string[] }>(this.adminUrl, 'POST', '/mocks/apply', scenario)
    const { applied } = await put()
    // Before anything else can fail: what each key had is what the end of the case puts back
    this.#touch(applied, before)
    // tunnel merges a rule into the one its key had, whose fields the file leaves out stay: a
    // fault's, an earlier scenario's. Those keys go and the file goes on again, so that each rule
    // is the file's; applied spells the keys as tunnel does
    const had = applied.filter((key) => before.some((rule) => rule.key === key))
    if (had.length > 0) {
      for (const key of had) {
        await call(this.adminUrl, 'DELETE', `/mocks?${new URLSearchParams({ key })}`)
      }
      await put()
    }
    // The next fault on them starts from the file's rule, and there is none to undo
    for (const key of applied) delete this.faulted[key]
    // tunnel's advice for every case: a script's state and a sequence replay's place start over,
    // or the case before answers this one's requests
    await call(this.adminUrl, 'POST', '/state/reset')
    return applied
  }

  /** A fault takes the place of the one before it on the key: it starts from the key's rule as it
   *  was before the first, and on a key with no rule of its own, from what answered it then, the
   *  wider rule that did or the mode. A delay so lets the request through as it went, where a rule
   *  of tunnel's defaults would answer it from the recordings (a 404 with none), and a status
   *  fault's answer does not stay under a delay */
  async fault(written: string, kind: FaultKind, opts: FaultOptions = {}): Promise<void> {
    // As tunnel spells it, which its rules, apply() and unfault() go by
    const key = canonicalKey(written)
    const fields = faultFields(kind, opts)
    const before = await rulesNow(this.adminUrl)
    const has = before.some((rule) => rule.key === key)
    const own = Object.hasOwn(this.faulted, key)
      ? this.faulted[key]!
      : (before.find((rule) => rule.key === key) ?? null)
    let from: object
    if (own !== null) from = own
    else {
      const wider = answering(key, before)
      if (wider !== undefined) {
        const { key: _, description: __, ...rest } = wider
        from = rest
      } else {
        const { default_mode } = await call<{ default_mode: string }>(
          this.adminUrl,
          'GET',
          '/config',
        )
        from = { mode: default_mode }
      }
      // The rule an earlier fault made goes, so that none of its fields stay
      if (has) await call(this.adminUrl, 'DELETE', `/mocks?${new URLSearchParams({ key })}`)
    }
    const { mock } = await call<{ mock: Rule }>(this.adminUrl, 'PATCH', '/mocks', {
      ...from,
      key,
      ...fields,
    })
    this.#touch([mock.key], before)
    if (!Object.hasOwn(this.faulted, key)) this.faulted[key] = own
  }

  async unfault(written: string): Promise<void> {
    const key = canonicalKey(written)
    if (!Object.hasOwn(this.faulted, key)) {
      throw usage(`net.unfault('${written}'): the case made no fault on ${written} to undo`)
    }
    await restoreRules(this.adminUrl, { [key]: this.faulted[key]! })
    delete this.faulted[key]
  }

  async wait(key: string, opts: WaitOptions = {}): Promise<number[]> {
    const { timeout = 10_000, count = 1, since = this.#stepSince } = opts
    const query = new URLSearchParams({
      key,
      count: String(count),
      since: String(since),
      timeout: String(timeout / 1000),
    })
    const { seqs, timed_out } = await call<{ seqs: number[]; timed_out: boolean }>(
      this.adminUrl,
      'GET',
      `/requests/wait?${query}`,
    )
    if (timed_out) {
      const message = `net.wait('${key}'): ${seqs.length} of ${count} requests after ${timeout} ms`
      throw new TurtleError('ASSERTION_FAILED', message, { data: { key, seqs, wanted: count } })
    }
    return seqs
  }

  request(target: string | number): NetRequest {
    const since = this.#stepSince
    return new NetRequest(target, async () => {
      const seq =
        typeof target === 'number' ? target : (await this.#rows({ key: target, since })).at(-1)?.seq
      return seq === undefined ? null : this.#exchange(seq)
    })
  }

  requests(filter: RequestFilter = {}): NetRequests {
    const since = filter.since ?? this.#stepSince
    const one = (seq: number) => this.#exchange(seq)
    return new NetRequests(filter, one, async () => {
      let rows = await this.#rows({ ...filter, since })
      if (filter.query !== undefined) {
        // By the query as toHaveQuery reads it, redacted, so that the two find the same requests
        const redact = await this.redaction()
        rows = rows.filter((row) =>
          hasQuery(redact.json(row.query) as Record<string, string>, filter.query),
        )
      }
      if (filter.body === undefined) return rows.map(({ seq }) => seq)
      const exchanges = await Promise.all(rows.map(({ seq }) => this.#exchange(seq)))
      return exchanges.flatMap((exchange) => {
        const json = exchange?.request.body_encoding === 'json' ? exchange.request.body : undefined
        return exchange !== null && matchesPartly(filter.body, json) ? [exchange.seq] : []
      })
    })
  }

  /** The rows of the log that match, oldest first, their paths redacted as request() redacts them:
   *  what `turtle requests` lists (iter-1) */
  async log(filter: RequestFilter): Promise<Row[]> {
    const rows = await this.#rows({ ...filter, since: filter.since ?? this.#stepSince })
    const redact = await this.redaction()
    // The fields a listing shows, and no others: tunnel's row has the whole url, the client and
    // more, which redaction would have to know of field by field
    return rows.map(({ seq, time, method, host, path, query, status, matched_by, mode }) => ({
      seq,
      time,
      method,
      host,
      ...(path !== undefined && { path: redact.url(path) }),
      query: redact.json(query) as Record<string, string>,
      status,
      matched_by,
      mode,
    }))
  }

  /** The exchanges since the step started, oldest first, redacted as request() reads them: a
   *  failed step's net.jsonl */
  async stepExchanges(): Promise<Exchange[]> {
    const rows = await this.#rows({ since: this.#stepSince })
    const exchanges = await Promise.all(rows.map(({ seq }) => this.#exchange(seq)))
    return exchanges.filter((exchange) => exchange !== null)
  }

  /** What redacts an exchange, and the App's log: turtle's sensitive names, net.redact's, and the
   *  headers tunnel redacts. Kept once tunnel has said, and asked again after a call that failed */
  redaction(): Promise<Redaction> {
    this.#redaction ??= call<{ redact_headers: string[] }>(this.adminUrl, 'GET', '/config').then(
      ({ redact_headers }) => redaction([...redact_headers, ...this.#redact]),
      (error: unknown) => {
        this.#redaction = undefined
        throw error
      },
    )
    return this.#redaction
  }

  /** Puts back what this case changed */
  restore(): Promise<void> {
    return restoreRules(this.adminUrl, this.touched)
  }

  /** Keeps what each key had before the first change this case made to it */
  #touch(keys: string[], before: Rule[]): void {
    for (const key of keys) {
      if (Object.hasOwn(this.touched, key)) continue
      this.touched[key] = before.find((rule) => rule.key === key) ?? null
    }
  }

  async #rows({ key, host, unmatched, since }: RequestFilter): Promise<Row[]> {
    const query = new URLSearchParams({ each: '1', since: String(since) })
    if (key !== undefined) query.set('key', key)
    if (host !== undefined) query.set('host', host)
    if (unmatched) query.set('unmatched', '1')
    return (await call<{ requests: Row[] }>(this.adminUrl, 'GET', `/requests?${query}`)).requests
  }

  /** One exchange, redacted wherever a token can be: no token gets out of the log through a case,
   *  its failures or its evidence (A§6.3), and a matcher compares what is left */
  async #exchange(seq: number): Promise<Exchange | null> {
    const exchange = await call<Exchange | null>(
      this.adminUrl,
      'GET',
      `/requests/${seq}`,
      undefined,
      { gone: true },
    )
    if (exchange === null) return null
    const redact = await this.redaction()
    const { request, response } = exchange
    return {
      ...exchange,
      request: {
        ...request,
        path: redact.url(request.path),
        query: redact.json(request.query) as Record<string, string>,
        url: redact.url(request.url),
        headers: redact.headers(request.headers),
        body: redact.body(request.body, request.body_encoding),
      },
      response: response && {
        ...response,
        headers: redact.headers(response.headers),
        body: redact.body(response.body, response.body_encoding),
      },
    }
  }
}

/** The net of a case, or of a session opened on one: on its device's tunnel (deviceTunnel), with the
 *  scenario `network` names applied, and tunnel's state cleared with or without
 *  one, as tunnel asks of each case: else the case before's script state and sequence replay's
 *  place answer this one's requests. Without a tunnel and a scenario there is none; a scenario
 *  without a tunnel is CONFIG_INVALID */
export async function openNet(
  config: NetConfig,
  network: string | null,
  {
    id,
    root,
    device,
    platform,
    type,
  }: { id: string; root: string; device: string; platform?: string; type?: string },
): Promise<CaseNet | undefined> {
  if (config === false) {
    if (network === null) return undefined
    throw new TurtleError(
      'CONFIG_INVALID',
      `${id}.md has network: ${network}, and turtle.config.ts has no tunnel to apply it on`,
      {
        hint: "Name a running tunnel in turtle.config.ts: net: { adminUrl: 'http://127.0.0.1:8000' }",
      },
    )
  }
  const adminUrl = await deviceTunnel(config, { id: device, platform, type })
  const net = new CaseNet(adminUrl, root, await lastSeq(adminUrl), { redact: config.redact })
  // apply() clears it after the rules it sets
  if (network !== null) await net.apply(network)
  else await call(adminUrl, 'POST', '/state/reset')
  return net
}
