// A client that refuses tunnel's certificate, as a device that does not trust tunnel's CA does, or
// an App that trusts no user CA: its ClientHello through the proxy's CONNECT, then a fatal
// unknown_ca alert once tunnel's certificate comes, which tunnel logs as a tls_failed row
import { connect, type Socket } from 'node:net'
import { Duplex } from 'node:stream'
import tls from 'node:tls'

/** Resolves once tunnel has closed the connection, its tls_failed row logged; rejects on a socket
 *  error, or after five seconds (review M6). `alert`, unknown_ca (48) unless another is given */
export async function refuseCertificate(
  proxyPort: number,
  host: string,
  alert = 48,
): Promise<void> {
  const socket = connect(proxyPort, '127.0.0.1')
  const failed = new Promise<never>((_, reject) => {
    socket.once('error', reject)
    setTimeout(
      () => reject(new Error('tunnel did not close the refused connection')),
      5_000,
    ).unref()
  })
  try {
    await Promise.race([refuse(socket, host, alert), failed])
  } finally {
    socket.destroy()
  }
}

async function refuse(socket: Socket, host: string, alert: number): Promise<void> {
  const hello = await new Promise<Buffer>((resolve) => {
    const capture = new Duplex({
      read() {},
      write(chunk: Buffer, _encoding, callback) {
        resolve(chunk)
        callback()
      },
    })
    tls.connect({ socket: capture, servername: host, maxVersion: 'TLSv1.2' }).on('error', () => {})
  })
  const next = () => new Promise<Buffer>((resolve) => socket.once('data', resolve))
  socket.write(`CONNECT ${host}:443 HTTP/1.1\r\nhost: ${host}:443\r\n\r\n`)
  const reply = String(await next())
  if (!reply.startsWith('HTTP/1.1 200')) throw new Error(`tunnel answered CONNECT with ${reply}`)
  socket.write(hello)
  // tunnel's first flight, its certificate in it
  await next()
  // alert, TLS 1.2, 2 bytes: fatal (2), the alert
  socket.write(Buffer.from([0x15, 0x03, 0x03, 0x00, 0x02, 0x02, alert]))
  await new Promise((resolve) => socket.on('close', resolve).resume())
}
