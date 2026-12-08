// What the generating scripts share: where things are, a small XML reader, and writing or
// checking a set of generated files.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'

/** demo/ios */
export const iosDir = join(import.meta.dirname, '..')
export const androidRes = join(iosDir, '../android/app/src/main/res')

export interface XmlElement {
  name: string
  attrs: Record<string, string>
  children: XmlElement[]
}

/** Enough XML for Android's resource files: elements and attributes; text and comments are skipped. */
export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { name: '#root', attrs: {}, children: [] }
  const stack = [root]
  const body = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '')
  for (const m of body.matchAll(/<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g)) {
    const [, closing, name, attrText, selfClosing] = m
    if (closing) {
      const open = stack.pop()
      if (open?.name !== name) throw new Error(`XML: </${name}> closes <${open?.name}>`)
      continue
    }
    const attrs: Record<string, string> = {}
    for (const a of attrText!.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]!] = a[2]!
    const element: XmlElement = { name: name!, attrs, children: [] }
    stack.at(-1)!.children.push(element)
    if (!selfClosing) stack.push(element)
  }
  if (stack.length !== 1) throw new Error(`XML: <${stack.at(-1)!.name}> is not closed`)
  const top = root.children[0]
  if (!top) throw new Error('XML: no element')
  return top
}

/** Every file under dir, as paths relative to it. */
export function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.'))
    .map((e) => relative(dir, join(e.parentPath, e.name)))
    .sort()
}

/**
 * Writes files (paths relative to dir) and deletes the ones in `owned` it no longer makes; with
 * --check, writes nothing and exits 1 when anything would change.
 */
export function checkOrWrite(
  label: string,
  dir: string,
  files: Map<string, string | Buffer>,
  owned: string[],
): void {
  const check = process.argv.includes('--check')
  const changed: string[] = []
  for (const [path, content] of files) {
    const full = join(dir, path)
    const want = typeof content === 'string' ? Buffer.from(content) : content
    if (existsSync(full) && readFileSync(full).equals(want)) continue
    changed.push(`${existsSync(full) ? 'changed' : 'missing'} ${path}`)
    if (!check) {
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, want)
    }
  }
  for (const path of owned) {
    if (files.has(path)) continue
    changed.push(`stale ${path}`)
    if (!check) {
      rmSync(join(dir, path))
      removeEmptyDirs(dirname(join(dir, path)), dir)
    }
  }
  const where = relative(iosDir, dir)
  if (changed.length === 0) {
    console.log(`${label}: ${files.size} files in ${where} are up to date`)
  } else if (check) {
    console.error(
      `${label}: out of date in ${where}; run node scripts/${label}.ts\n  ${changed.join('\n  ')}`,
    )
    process.exit(1)
  } else {
    console.log(`${label}: wrote ${where}\n  ${changed.join('\n  ')}`)
  }
}

function removeEmptyDirs(dir: string, stop: string): void {
  while (dir.startsWith(stop) && dir !== stop && readdirSync(dir).length === 0) {
    rmdirSync(dir)
    dir = dirname(dir)
  }
}
