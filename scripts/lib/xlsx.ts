import { inflateRawSync } from 'node:zlib'

/**
 * A small reader for .xlsx files (the first sheet only), using no extra libraries.
 * An .xlsx file is a zip archive of XML files. Returns rows as { columnLetter: text }.
 */

function readZip(buf: Buffer): Map<string, Buffer> {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Not an .xlsx file (no zip directory found).')
  const count = buf.readUInt16LE(eocd + 10)
  let pos = buf.readUInt32LE(eocd + 16)
  const files = new Map<string, Buffer>()
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('Damaged zip directory in the .xlsx file.')
    const method = buf.readUInt16LE(pos + 10)
    const compressedSize = buf.readUInt32LE(pos + 20)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localOffset = buf.readUInt32LE(pos + 42)
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen)
    pos += 46 + nameLen + extraLen + commentLen
    if (name !== 'xl/sharedStrings.xml' && !name.startsWith('xl/worksheets/')) continue
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Damaged zip entry in the .xlsx file.')
    const dataStart = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28)
    const raw = buf.subarray(dataStart, dataStart + compressedSize)
    if (method === 0) files.set(name, raw)
    else if (method === 8) files.set(name, inflateRawSync(raw))
    else throw new Error(`Unsupported zip compression (${method}) in the .xlsx file.`)
  }
  return files
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function textOf(xml: string): string {
  let out = ''
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1]
  return decodeEntities(out)
}

export function readFirstSheet(buf: Buffer): Record<string, string>[] {
  const files = readZip(buf)
  const sheet = files.get('xl/worksheets/sheet1.xml')
  if (!sheet) throw new Error('The .xlsx file has no first sheet (xl/worksheets/sheet1.xml).')
  const shared: string[] = []
  const sst = files.get('xl/sharedStrings.xml')
  if (sst) for (const m of sst.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]))
  const rows: Record<string, string>[] = []
  for (const rowMatch of sheet.toString('utf8').matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: Record<string, string> = {}
    for (const c of (rowMatch[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(c[1])
      if (!ref) continue
      const type = /\bt="([^"]*)"/.exec(c[1])?.[1] ?? 'n'
      const inner = c[2] ?? ''
      let value = ''
      if (type === 'inlineStr') value = textOf(inner)
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1]
        if (v !== undefined) value = type === 's' ? (shared[Number(v)] ?? '') : decodeEntities(v)
      }
      row[ref[1]] = value
    }
    rows.push(row)
  }
  return rows
}
