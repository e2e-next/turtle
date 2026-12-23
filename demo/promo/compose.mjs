// Puts a film together from its recordings, by its timeline: <film>.mp4 and <film>.gif here.
//
//   node demo/promo/compose.mjs <timeline.json> <the recordings' directory> [--still <seconds> …]
//
// --still writes a PNG of each of those moments in the recordings' directory instead of the film.
// A time in a timeline is in seconds: of a terminal's recording, from its start; of a run's, from the
// run's first event.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const here = dirname(fileURLToPath(import.meta.url))
const [timeline, from, flag, ...stills] = process.argv.slice(2)
const film = JSON.parse(readFileSync(timeline, 'utf8'))
const raw = resolve(from)
const name = basename(timeline, '.json')
const work = join(raw, `.${name}`)
rmSync(work, { recursive: true, force: true })
mkdirSync(join(work, 'out'), { recursive: true })
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
const href = (path) => pathToFileURL(path).href

/** The pictures of a video between two moments, 30 a second, and which one a moment is */
let grabbed = 0
function grab(file, start, end) {
  const dir = join(work, `grab-${grabbed++}`)
  mkdirSync(dir)
  const since = Math.max(0, start)
  // Read from its start: simctl writes a picture when the screen changes, so a seek lands on the next
  // change, however far on, and all after it would come early. Its last picture stays, for the same reason
  ffmpeg('-i', file, '-vf', `fps=30:start_time=0,tpad=stop_mode=clone:stop_duration=${end},trim=${since}:${end + 0.3}`, '-q:v', '2', join(dir, '%05d.jpg'))
  const at = (n) => join(dir, `${String(n).padStart(5, '0')}.jpg`)
  return (seconds) => {
    let n = Math.max(1, Math.round((seconds - since) * 30) + 1)
    while (n > 1 && !existsSync(at(n))) n--
    return href(at(n))
  }
}

/** A run's recordings, on one clock */
const takes = new Map()
function take(dir) {
  if (!takes.has(dir)) {
    const at = join(raw, dir)
    const { video = 'phone.mov', phoneAt, marks, frames } = JSON.parse(readFileSync(join(at, 'frames.json'), 'utf8'))
    const zero = Date.parse(JSON.parse(readFileSync(join(at, 'events.jsonl'), 'utf8').split('\n')[0]).at)
    takes.set(dir, {
      video: join(at, video),
      phoneAt: (phoneAt - zero) / 1000,
      button: marks.button,
      clicked: marks.clicked && (marks.clicked - zero) / 1000,
      // Its panel is 560 px wide at the page's top left, its frames twice that
      monitor: (seconds, down = 0) => ({
        src: href(join(at, 'monitor', (frames.findLast((one) => one.at <= zero + seconds * 1000) ?? frames[0]).name)),
        crop: { x: 0, y: down * 2, width: 1120 },
      }),
    })
  }
  return takes.get(dir)
}

/** What each scene shows at a share of it, 0 to 1 */
const read = (path) => ({ path, text: readFileSync(join(raw, 'files', path), 'utf8') })
const scenes = film.scenes.map((scene) => {
  const { caption, badge, tag, device } = scene
  const said = { caption, badge, tag, device }
  const at = (share, [a, b]) => a + (b - a) * share
  if (scene.terminal) {
    // One stretch of the recording, or several cut together
    const clips = scene.terminal.map((clip) => ({ clip, picture: grab(join(raw, 'terminal.mp4'), ...clip) }))
    return (share) => {
      const n = Math.min(clips.length - 1, Math.floor(share * clips.length))
      const { clip, picture } = clips[n]
      return { ...said, terminal: { src: picture(at(share * clips.length - n, clip)), crop: scene.crop, window: scene.window } }
    }
  }
  if (scene.md) {
    return (share) => {
      const seconds = share * scene.seconds
      const shown = (since) => Math.min(1, Math.max(0, (seconds - since) / 0.25))
      return { ...said, md: shown(0), ts: shown(scene.tsAfter) }
    }
  }
  const run = take(scene.run)
  const phone = grab(run.video, scene.from - run.phoneAt, scene.to - run.phoneAt)
  return (share) => {
    const seconds = at(share, [scene.from, scene.to])
    // Scrolled in the middle of the scene, still before and after it to be read
    const eased = Math.min(1, Math.max(0, (share - 0.4) / 0.2))
    const down = at(eased * eased * (3 - 2 * eased), scene.scroll ?? [0, 0])
    // The click record.mjs made, shown for the half second around it
    const { clicked, button } = run
    const click = clicked !== undefined && Math.abs(seconds - clicked) < 0.25 ? { x: button.x + button.width / 2, y: button.y + button.height / 2 - down } : null
    return { ...said, click, monitor: run.monitor(seconds, down), phone: { src: phone(seconds - run.phoneAt) } }
  }
})
const total = film.scenes.reduce((sum, { seconds }) => sum + seconds, 0)
function frameAt(seconds) {
  let start = 0
  for (const [n, { seconds: length }] of film.scenes.entries()) {
    if (seconds < start + length || n === scenes.length - 1) {
      return scenes[n](Math.min(1, (seconds - start) / length))
    }
    start += length
  }
}

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] })
const context = await browser.newContext({ viewport: { width: 1200, height: 750 }, deviceScaleFactor: 1.6 })
const shown = film.scenes.find(({ md }) => md)
const both = shown && { md: read(shown.md), ts: read(shown.ts), mark: shown.mark }
const pages = await Promise.all(
  Array.from({ length: 4 }, async () => {
    const page = await context.newPage()
    await page.goto(href(join(here, 'stage.html')))
    if (both) await page.evaluate((one) => files(one), both)
    return page
  }),
)
const shots = flag === '--still' ? stills.map(Number) : Array.from({ length: Math.round(total * 30) }, (_, n) => n / 30)
await Promise.all(
  pages.map(async (page, which) => {
    for (let n = which; n < shots.length; n += pages.length) {
      await page.evaluate((frame) => show(frame), frameAt(shots[n]))
      const path = flag === '--still' ? join(raw, `${name}-${shots[n]}.png`) : join(work, 'out', `${String(n).padStart(5, '0')}.png`)
      await page.screenshot({ path })
    }
  }),
)
await browser.close()
if (flag !== '--still') {
  const made = ['-framerate', '30', '-i', join(work, 'out', '%05d.png')]
  ffmpeg(...made, '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(here, `${name}.mp4`))
  ffmpeg(...made, '-filter_complex', `fps=${film.gifFps},scale=1200:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, join(here, `${name}.gif`))
  rmSync(work, { recursive: true, force: true })
  console.log(`${name}: ${total.toFixed(1)} s`)
}
