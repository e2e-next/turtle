// What turtle says of a real iPhone's Wi-Fi proxy (ios-net-real-device)
import assert from 'node:assert/strict'
import type { NetworkInterfaceInfo } from 'node:os'
import { test } from 'node:test'
import { macAddresses, wifiProxy } from '../src/wifi-proxy.ts'

const at = (address: string, more: Partial<NetworkInterfaceInfo> = {}) =>
  ({ address, family: 'IPv4', internal: false, ...more }) as NetworkInterfaceInfo

test("the Mac's addresses are those of its networks as they are now: not its loopback, a VPN's, a virtual machine's, one no router gave, or an IPv6 one", () => {
  const found = macAddresses({
    lo0: [at('127.0.0.1', { internal: true })],
    en0: [at('fe80::1', { family: 'IPv6' }), at('192.168.1.20')],
    en7: [at('10.0.0.5')],
    en8: [at('169.254.3.4')],
    utun4: [at('100.64.0.7')],
    bridge100: [at('192.168.64.1')],
  })

  assert.deepEqual(found, ['192.168.1.20', '10.0.0.5'])
})

test('what a person sets has the address, the port and the way back; a tunnel no network reaches, and a Mac on none, say so and give no address', () => {
  const said = wifiProxy({ host: '0.0.0.0', port: 8890 }, ['192.168.1.20', '10.0.0.5'])
  assert.match(
    said,
    /Manual, Server 192\.168\.1\.20 or 10\.0\.0\.5, Port 8890; Off once you are done/,
  )

  const alone = wifiProxy({ host: '127.0.0.1', port: 8890 }, ['192.168.1.20'])
  assert.match(
    alone,
    /tunnel listens on 127\.0\.0\.1 alone, start it with --proxy-host 0\.0\.0\.0$/,
  )
  assert.doesNotMatch(alone, /Server/)

  assert.match(wifiProxy({ port: 8890 }, []), /this Mac is on no network now$/)
})
