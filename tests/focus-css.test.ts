import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync('src/style.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** Every innermost rule of the style sheet (media blocks included), in file order. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m, order) => ({ selector: m[1].trim(), body: m[2].trim(), order }))
const focusRules = rules.filter((r) => /:focus/.test(r.selector))
const forFields = focusRules.filter((r) => /(^|,)\s*(input|select)(\[[^\]]*\])?:focus-visible/.test(r.selector))

describe('one focus ring', () => {
  it('no rule that handles focus draws a halo, a glow or a second line (no box-shadow at all)', () => {
    for (const r of focusRules) expect(r.body, r.selector).not.toMatch(/box-shadow/)
  })

  it('has exactly one rule for the focus of typing fields, selects and the date field', () => {
    expect(forFields).toHaveLength(1)
  })

  it('draws a field focus as its own border turning accent plus one 1px accent line just inside it (2px in all): no grey line, no gap', () => {
    const r = forFields[0]
    expect(r.selector).toMatch(/button:not\([^)]*\):focus-visible/) // the pill buttons use the same look; borderless buttons opt out
    expect(r.body).toMatch(/outline:\s*1px solid var\(--accent\)/)
    expect(r.body).toMatch(/outline-offset:\s*-1px/)
    // the border colour wins over every field's own border rule, whatever order they come in
    expect(r.body).toMatch(/border-color:\s*var\(--accent\)\s*!important/)
    // it changes colour only: no border width or style (that would move the field)
    expect(r.body).not.toMatch(/(^|;)\s*border:/)
    expect(r.body).not.toMatch(/border-width/)
  })

  it('draws a shape with no border of its own (tabs, segmented choices, links, rows, summaries, scroll boxes) with a plain 2px accent ring', () => {
    const plain = focusRules.filter((r) => /summary:focus-visible|a:focus-visible|\[tabindex\]:focus-visible/.test(r.selector) && /outline:/.test(r.body))
    expect(plain.length).toBeGreaterThan(0)
    for (const r of plain) expect(r.body).toMatch(/outline:\s*2px solid var\(--accent\)/)
    // the rule comes after the field rule, so for these shapes it wins
    expect(Math.max(...forFields.map((f) => f.order))).toBeLessThan(Math.min(...plain.map((p) => p.order)))
  })

  it('no element can get both the accent-border ring and the plain ring with a gap (the two together would be a double ring)', () => {
    const bordered = forFields[0]
    const optedOut = (/button:not\(([^)]*)\)/.exec(bordered.selector)?.[1] ?? '').split(',').map((x) => x.trim())
    const plain = focusRules.filter((r) => /outline-offset:\s*[1-9]/.test(r.body))
    expect(plain.length).toBeGreaterThan(0)
    for (const r of plain) {
      for (const part of r.selector.split(/,(?![^(]*\))/).map((x) => x.trim().replace(/:focus-visible$/, ''))) {
        if (/^(summary|a|\.details-who)$/.test(part)) continue // a link, a summary and a heading: never given the bordered look
        if (part === '[tabindex]:not(button, input, select)') continue // buttons and fields are left to the other rule
        expect(optedOut, `${part} has the plain ring with a gap, so the bordered rule must leave it out`).toContain(part)
      }
    }
    // the plain ring is never offered to a bordered round day or pill of the calendar
    expect(optedOut).not.toContain('.cal .day')
    expect(plain.map((r) => r.selector).join(' ')).not.toMatch(/\.cal \.day/)
  })

  it('tints the part of the date being typed with the accent tint, not the system blue', () => {
    const parts = rules.filter((r) => /datetime-edit-(month|day|year)-field/.test(r.selector))
    expect(parts).toHaveLength(1)
    expect(parts[0].selector.match(/:focus-within/g)).toHaveLength(3)
    expect(parts[0].body).toMatch(/background-color:\s*var\(--accent-soft\)/)
  })

  it('tints the controls the browser draws itself with the accent, and lets color-scheme follow the look', () => {
    expect(rules.some((r) => /^input, select$/.test(r.selector) && /accent-color:\s*var\(--accent\)/.test(r.body))).toBe(true)
    expect(css).toMatch(/color-scheme:\s*light/)
    expect(css).toMatch(/color-scheme:\s*dark/)
  })
})

describe('icons need no image address', () => {
  it('has no url(), data: address or image file in the style sheet (a strict content policy may refuse them)', () => {
    expect(css).not.toMatch(/url\(/)
    expect(css).not.toMatch(/data:(image|application|text)/)
  })

  it('draws the select arrow and the date icon as inline pictures in the page, never as <img> or an image address', () => {
    const files: string[] = []
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(f)) files.push(p)
      }
    }
    walk('src')
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      expect(text, f).not.toMatch(/<img\b/)
      expect(text, f).not.toMatch(/data:image/)
    }
    const icons = readFileSync('src/ui/icons.tsx', 'utf8')
    expect(icons).toMatch(/<svg className=\{className\}/g)
    expect(icons).toMatch(/export function Chevron/)
    expect(icons).toMatch(/export function CalendarIcon/)
  })
})
