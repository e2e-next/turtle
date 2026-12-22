// The Wi-Fi proxy of a real iPhone (ios-net-real-device): an App there that does not read
// -TurtleProxy goes through tunnel by it alone. No command reads or sets it, so a person does, and
// turtle says what to set, and where nothing came through tunnel.
import { networkInterfaces } from 'node:os'

/** This Mac's addresses on its networks, over Wi-Fi or a cable, and not a VPN's or a virtual
 *  machine's: as they are now, where tunnel's lan_ips are those it started with */
export const macAddresses = (interfaces = networkInterfaces()): string[] =>
  Object.entries(interfaces)
    .filter(([name]) => /^en\d+$/.test(name))
    .flatMap(([, each]) => each ?? [])
    .filter(({ family, internal, address }) => {
      return family === 'IPv4' && !internal && !address.startsWith('169.254.')
    })
    .map(({ address }) => address)

/** What a person sets on the iPhone for tunnel's proxy, as device prepare and doctor say it */
export function wifiProxy(
  { host, port }: { host?: string; port: number },
  addresses = macAddresses(),
): string {
  const who =
    "an App that does not read TurtleProxy goes through tunnel by the iPhone's Wi-Fi proxy"
  if (host !== undefined && /^(127\.|::1$|localhost$)/.test(host)) {
    return `${who}, which cannot reach it: tunnel listens on ${host} alone, start it with --proxy-host 0.0.0.0`
  }
  if (addresses.length === 0) return `${who}, and this Mac is on no network now`
  return (
    `${who}, which you set: with the iPhone on this Mac's network, Settings > Wi-Fi > (i) > ` +
    `Configure Proxy > Manual, Server ${addresses.join(' or ')}, Port ${port}; Off once you are ` +
    'done (docs/ca.md)'
  )
}

/** What a session's call and a run say where tunnel had no request at all on a real iPhone. It
 *  fails nothing: the App may have made none */
export const NOTHING_CAME =
  'tunnel has had no request yet: the App made none, or they do not get there. One that does not ' +
  "read TurtleProxy needs the iPhone on this Mac's network, and its Wi-Fi proxy set to the address " +
  'and port npx turtle doctor has'
