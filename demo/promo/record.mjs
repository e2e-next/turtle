// Records one run of a case, the monitor's page and the device's screen, on this Mac's clock.
//
//   cd <the recording project>
//   node <demo/promo>/record.mjs --case <id> --udid <simulator> --out <dir> [--iphone] [--analyse]
//
// The project needs a monitor up and one run before this one: the page is opened on that run and
// follows on to the new one. <dir> gets monitor/<n>.png with frames.json, phone.mov with its start,
// and events.jsonl, the run's own. --iphone: the udid is a real iPhone's, and its screen is in phone.mp4.
// --analyse clicks AI analysis once the run is over, and records on
// till its answer is there.
import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

const { chromium } = createRequire(import.meta.url)('playwright')
const { values: args } = parseArgs({
  options: {
    case: { type: 'string' },
    udid: { type: 'string' },
    out: { type: 'string' },
    iphone: { type: 'boolean', default: false },
    analyse: { type: 'boolean', default: false },
  },
})
const out = resolve(args.out)
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'monitor'), { recursive: true })
const { url } = JSON.parse(readFileSync('.turtle/monitor.json', 'utf8'))
const runs = () => readdirSync('runs').filter((name) => /^\d{4}-/.test(name)).sort()
const before = runs()

// A page 560 px wide puts a step's screenshot under the steps, not beside them, and the flag makes the
// frames twice as large: the context's deviceScaleFactor does not reach a screencast
const browser = await chromium.launch({
  args: ['--force-device-scale-factor=2', '--hide-scrollbars', '--window-size=560,1600'],
})
const context = await browser.newContext({ viewport: null })
const page = await context.newPage()
await page.goto(`${url}/#/run/${before.at(-1)}`)
await page.waitForSelector('#detail .meta')
// The case's panel alone, held at the top left of the page, is what the film shows of it. One thing
// is left out of it, as the film is public: the device's udid
await page.addStyleTag({
  content: '#detail { position: fixed; inset: 0 auto auto 0; width: 560px; z-index: 9; background: #fff }',
})
await page.evaluate(() => {
  const hide = () => {
    for (const div of document.querySelectorAll('#detail .meta > div')) {
      if (div.querySelector('dt')?.textContent === 'Device') div.remove()
    }
  }
  hide()
  new MutationObserver(hide).observe(document.body, { childList: true, subtree: true })
})
const cdp = await context.newCDPSession(page)
const frames = []
cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
  const name = `${String(frames.length).padStart(5, '0')}.png`
  writeFileSync(join(out, 'monitor', name), Buffer.from(data, 'base64'))
  frames.push({ name, at: metadata.timestamp * 1000 })
  void cdp.send('Page.screencastFrameAck', { sessionId })
})
// Every frame: the answer of AI analysis is painted once, and a frame left out may be that one
await cdp.send('Page.startScreencast', { format: 'png' })

const video = args.iphone ? 'phone.mp4' : 'phone.mov'
const recorder = args.iphone
  ? ['devicectl', 'device', 'capture', 'screenrecording', '--device', args.udid, '--destination', join(out, video)]
  : ['simctl', 'io', args.udid, 'recordVideo', '--codec=h264', '--force', join(out, video)]
const phone = spawn('xcrun', recorder)
const phoneAt = await new Promise((done, fail) => {
  const said = (text) => String(text).includes('Recording started') && done(Date.now())
  phone.stdout.on('data', said)
  phone.stderr.on('data', said)
  phone.on('exit', () => fail(new Error(`${recorder[0]} recorded nothing`)))
})

const run = spawn('npx', ['turtle', 'run', '--case', args.case], { stdio: 'inherit' })
const exitCode = await new Promise((done) => run.on('exit', done))
await sleep(2500)
const marks = { exitCode, ended: Date.now() }
if (args.analyse) {
  const button = page.getByRole('button', { name: 'AI analysis' })
  marks.button = await button.boundingBox()
  marks.clicked = Date.now()
  await button.click()
  await page.waitForSelector('#explain .cause', { timeout: 300_000 })
  marks.answered = Date.now()
  await sleep(4000)
}
await cdp.send('Page.stopScreencast')
phone.kill('SIGINT')
await new Promise((done) => phone.on('exit', done))
await browser.close()

const made = runs().find((name) => !before.includes(name))
copyFileSync(join('runs', made, 'events.jsonl'), join(out, 'events.jsonl'))
writeFileSync(join(out, 'frames.json'), JSON.stringify({ run: made, video, phoneAt, marks, frames }))
console.log(`${made}: exit code ${exitCode}, ${frames.length} frames of the monitor`)
process.exit(0)
