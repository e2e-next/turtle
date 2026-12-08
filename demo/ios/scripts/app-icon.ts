// Writes Pond/Resources/Assets.xcassets/AppIcon.appiconset: Android's adaptive icon
// (res/mipmap-anydpi/ic_launcher.xml, its foreground on its background) as one 1024×1024 opaque PNG,
// full bleed, for iOS to mask. Of the adaptive icon's 108dp layers it takes the 72dp in the middle,
// the part Android's masks show. Drawn by macOS's own SVG renderer (svg-to-png.swift, built with
// xcrun swiftc). `node scripts/app-icon.ts`, or `--check` to fail when the PNG is out of date.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { androidRes, checkOrWrite, iosDir, listFiles, parseXml } from './common.ts'
import { resolveColor, vectorToSvg } from './vector.ts'

const SIZE = 1024
const LAYER = 108
const SHOWN = 72
const iconSet = join(iosDir, 'Pond/Resources/Assets.xcassets/AppIcon.appiconset')

const adaptive = parseXml(readFileSync(join(androidRes, 'mipmap-anydpi/ic_launcher.xml'), 'utf8'))
const layer = (name: string) => {
  const ref = adaptive.children.find((c) => c.name === name)?.attrs['android:drawable']
  if (!ref) throw new Error(`ic_launcher.xml has no <${name} android:drawable>`)
  return ref
}
const background = resolveColor(layer('background'))
if (background.opacity !== 1) throw new Error('the launcher background is not opaque')
const foreground = layer('foreground').match(/^@drawable\/(\w+)$/)?.[1]
if (!foreground) throw new Error(`foreground ${layer('foreground')} is not a drawable`)

const inset = (LAYER - SHOWN) / 2
const svg = vectorToSvg(
  readFileSync(join(androidRes, `drawable/${foreground}.xml`), 'utf8'),
  `${foreground}.xml`,
  {
    template: false,
    viewBox: `${inset} ${inset} ${SHOWN} ${SHOWN}`,
    background: background.color,
    size: SIZE,
  },
)

const work = mkdtempSync(join(tmpdir(), 'pond-app-icon-'))
let png: Buffer
try {
  writeFileSync(join(work, 'icon.svg'), svg)
  execFileSync(
    'xcrun',
    ['swiftc', '-O', '-o', join(work, 'svg-to-png'), join(import.meta.dirname, 'svg-to-png.swift')],
    {
      stdio: 'inherit',
    },
  )
  execFileSync(
    join(work, 'svg-to-png'),
    [join(work, 'icon.svg'), join(work, 'icon.png'), String(SIZE)],
    {
      stdio: 'inherit',
    },
  )
  png = readFileSync(join(work, 'icon.png'))
} finally {
  rmSync(work, { recursive: true, force: true })
}

const files = new Map<string, string | Buffer>([
  ['AppIcon.png', png],
  [
    'Contents.json',
    JSON.stringify(
      {
        images: [
          { filename: 'AppIcon.png', idiom: 'universal', platform: 'ios', size: `${SIZE}x${SIZE}` },
        ],
        info: { author: 'xcode', version: 1 },
      },
      null,
      2,
    ) + '\n',
  ],
])
checkOrWrite('app-icon', iconSet, files, listFiles(iconSet))
