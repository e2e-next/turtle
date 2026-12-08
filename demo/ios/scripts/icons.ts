// Writes one imageset per Android res/drawable/ic_*.xml (but the launcher's) into
// Pond/Resources/Assets.xcassets: the VectorDrawable as an SVG, kept as a vector. Icons Android
// tints are templates, drawn in black for SwiftUI to tint; ic_*_filled and ic_pond_logo keep their
// colours. `node scripts/icons.ts`, or `--check` to fail when the imagesets are out of date.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { androidRes, checkOrWrite, iosDir, listFiles } from './common.ts'
import { vectorToSvg } from './vector.ts'

const drawableDir = join(androidRes, 'drawable')
const catalog = join(iosDir, 'Pond/Resources/Assets.xcassets')

const json = (o: unknown) => JSON.stringify(o, null, 2) + '\n'

const files = new Map<string, string>()
files.set('Contents.json', json({ info: { author: 'xcode', version: 1 } }))
for (const name of readdirSync(drawableDir).sort()) {
  const m = name.match(/^(ic_\w+)\.xml$/)
  if (!m || m[1]!.startsWith('ic_launcher_')) continue
  const icon = m[1]!
  const template = !(icon.endsWith('_filled') || icon === 'ic_pond_logo')
  const svg = vectorToSvg(readFileSync(join(drawableDir, name), 'utf8'), name, { template })
  files.set(`${icon}.imageset/${icon}.svg`, svg)
  files.set(
    `${icon}.imageset/Contents.json`,
    json({
      images: [{ filename: `${icon}.svg`, idiom: 'universal' }],
      info: { author: 'xcode', version: 1 },
      properties: {
        'preserves-vector-representation': true,
        'template-rendering-intent': template ? 'template' : 'original',
      },
    }),
  )
}
const owned = listFiles(catalog).filter(
  (p) => p === 'Contents.json' || /^ic_\w+\.imageset\//.test(p),
)
checkOrWrite('icons', catalog, files, owned)
