// Android's VectorDrawable as SVG, for the icons (icons.ts) and the App icon (app-icon.ts).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { androidRes, parseXml, type XmlElement } from './common.ts'

/** Android's colours by name, `@color/…` followed to the end. */
function readColors(): Map<string, string> {
  const xml = readFileSync(join(androidRes, 'values/colors.xml'), 'utf8')
  const raw = new Map<string, string>()
  for (const m of xml.matchAll(/<color\s+name="([^"]+)"\s*>([^<]+)<\/color>/g))
    raw.set(m[1]!, m[2]!.trim())
  return raw
}
const colors = readColors()

/** An Android colour as an SVG colour and its opacity. */
export function resolveColor(value: string): { color: string; opacity: number } {
  let v = value
  for (let i = 0; v.startsWith('@color/'); i++) {
    const next = colors.get(v.slice('@color/'.length))
    if (next === undefined || i > 10) throw new Error(`colour ${value} not found in colors.xml`)
    v = next
  }
  if (v === '@android:color/white') v = '#FFFFFFFF'
  if (v === '@android:color/black') v = '#FF000000'
  let hex = v.match(/^#([0-9a-fA-F]+)$/)?.[1]
  if (!hex) throw new Error(`colour ${value} is not one icons.ts reads`)
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join('')
  if (hex.length === 6) hex = 'FF' + hex
  if (hex.length !== 8) throw new Error(`colour ${value} is not one icons.ts reads`)
  return { color: '#' + hex.slice(2).toUpperCase(), opacity: parseInt(hex.slice(0, 2), 16) / 255 }
}

const num = (s: string | undefined, fallback: number) => (s === undefined ? fallback : Number(s))
const fmt = (n: number) => String(Math.round(n * 10000) / 10000)

const GROUP_ATTRS = new Set([
  'android:name',
  'android:translateX',
  'android:translateY',
  'android:rotation',
  'android:pivotX',
  'android:pivotY',
  'android:scaleX',
  'android:scaleY',
])
const PATH_ATTRS = new Set([
  'android:name',
  'android:pathData',
  'android:fillColor',
  'android:fillAlpha',
  'android:fillType',
  'android:strokeColor',
  'android:strokeAlpha',
  'android:strokeWidth',
  'android:strokeLineCap',
  'android:strokeLineJoin',
  'android:strokeMiterLimit',
])
const VECTOR_ATTRS = new Set([
  'xmlns:android',
  'xmlns:aapt',
  'android:width',
  'android:height',
  'android:viewportWidth',
  'android:viewportHeight',
  'android:tint',
])

function only(e: XmlElement, allowed: Set<string>, file: string): void {
  for (const a of Object.keys(e.attrs)) {
    if (!allowed.has(a)) throw new Error(`${file}: <${e.name} ${a}> is not one icons.ts converts`)
  }
}

/** An Android colour attribute as SVG paint; a template's colours are all black. */
function paint(
  kind: 'fill' | 'stroke',
  value: string | undefined,
  alpha: string | undefined,
  template: boolean,
): string[] {
  if (value === undefined) return kind === 'fill' ? ['fill="none"'] : []
  const { color, opacity } = resolveColor(value)
  const out = [`${kind}="${template ? '#000000' : color}"`]
  const o = opacity * num(alpha, 1)
  if (o < 1) out.push(`${kind}-opacity="${fmt(o)}"`)
  return out
}

function convertChildren(
  children: XmlElement[],
  template: boolean,
  file: string,
  indent: string,
): string[] {
  const out: string[] = []
  for (const c of children) {
    if (c.name === 'group') {
      only(c, GROUP_ATTRS, file)
      const a = c.attrs
      const tx = num(a['android:translateX'], 0)
      const ty = num(a['android:translateY'], 0)
      const r = num(a['android:rotation'], 0)
      const px = num(a['android:pivotX'], 0)
      const py = num(a['android:pivotY'], 0)
      const sx = num(a['android:scaleX'], 1)
      const sy = num(a['android:scaleY'], 1)
      // Android: translate(t + pivot) · rotate · scale · translate(-pivot).
      const t: string[] = []
      if (tx + px !== 0 || ty + py !== 0) t.push(`translate(${fmt(tx + px)} ${fmt(ty + py)})`)
      if (r !== 0) t.push(`rotate(${fmt(r)})`)
      if (sx !== 1 || sy !== 1) t.push(`scale(${fmt(sx)} ${fmt(sy)})`)
      if (px !== 0 || py !== 0) t.push(`translate(${fmt(-px)} ${fmt(-py)})`)
      out.push(`${indent}<g${t.length ? ` transform="${t.join(' ')}"` : ''}>`)
      out.push(...convertChildren(c.children, template, file, indent + '  '))
      out.push(`${indent}</g>`)
    } else if (c.name === 'path') {
      only(c, PATH_ATTRS, file)
      const a = c.attrs
      const attrs = [`d="${a['android:pathData']}"`]
      attrs.push(...paint('fill', a['android:fillColor'], a['android:fillAlpha'], template))
      if (a['android:fillType'] === 'evenOdd') attrs.push('fill-rule="evenodd"')
      attrs.push(...paint('stroke', a['android:strokeColor'], a['android:strokeAlpha'], template))
      if (a['android:strokeColor'] !== undefined) {
        attrs.push(`stroke-width="${fmt(num(a['android:strokeWidth'], 0))}"`)
        const cap = a['android:strokeLineCap']
        const join = a['android:strokeLineJoin']
        if (cap && cap !== 'butt') attrs.push(`stroke-linecap="${cap}"`)
        if (join && join !== 'miter') attrs.push(`stroke-linejoin="${join}"`)
        if (a['android:strokeMiterLimit'])
          attrs.push(`stroke-miterlimit="${a['android:strokeMiterLimit']}"`)
      }
      out.push(`${indent}<path ${attrs.join(' ')}/>`)
    } else {
      throw new Error(`${file}: <${c.name}> is not one icons.ts converts`)
    }
  }
  return out
}

/** A VectorDrawable as an SVG. viewBox lets a caller draw a part of it, as the App icon does. */
export function vectorToSvg(
  xml: string,
  file: string,
  options: { template: boolean; viewBox?: string; background?: string; size?: number },
): string {
  const v = parseXml(xml)
  if (v.name !== 'vector') throw new Error(`${file}: not a <vector>`)
  only(v, VECTOR_ATTRS, file)
  const dp = (s: string | undefined) => {
    const m = s?.match(/^([\d.]+)dp$/)
    if (!m) throw new Error(`${file}: size ${s} is not in dp`)
    return Number(m[1])
  }
  const vw = num(v.attrs['android:viewportWidth'], NaN)
  const vh = num(v.attrs['android:viewportHeight'], NaN)
  const tint = v.attrs['android:tint']
  if (tint !== undefined && !options.template)
    throw new Error(`${file}: tinted, but not a template`)
  if (tint === undefined && options.template)
    throw new Error(`${file}: a template Android does not tint`)
  const width = options.size ?? dp(v.attrs['android:width'])
  const height = options.size ?? dp(v.attrs['android:height'])
  const viewBox = options.viewBox ?? `0 0 ${fmt(vw)} ${fmt(vh)}`
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}" height="${fmt(height)}" viewBox="${viewBox}">`,
  ]
  if (options.background) {
    out.push(
      `  <rect x="0" y="0" width="${fmt(vw)}" height="${fmt(vh)}" fill="${options.background}"/>`,
    )
  }
  out.push(...convertChildren(v.children, options.template, file, '  '), '</svg>')
  return out.join('\n') + '\n'
}
