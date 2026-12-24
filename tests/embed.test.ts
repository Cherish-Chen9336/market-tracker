import { describe, expect, it } from 'vitest'
import { embedJson } from '../scripts/embed.ts'

/** What the browser does with the embedded text: it is read as a JavaScript expression. */
const decode = (text: string): unknown => new Function(`return (${text})`)()

describe('embedding the snapshot in the page', () => {
  const tricky = {
    name: 'A<B',
    close: '</script><script>alert(1)</script>',
    slash: 'back\\slash <!-- and \u2028 and \u2029 and "quotes"',
    nested: [{ 'k<ey': 'v<' }],
  }
  it('gives back exactly the same data, with each < as a single escape', () => {
    const text = embedJson(tricky)
    expect(decode(text)).toEqual(tricky)
    expect((decode(text) as typeof tricky).name).toBe('A<B')
    expect(text).toContain('A\\u003cB')
    expect(text).not.toContain('\\\\u003c')
  })
  it('leaves no raw <, U+2028 or U+2029 in the text', () => {
    const text = embedJson(tricky)
    expect(text).not.toMatch(/[<\u2028\u2029]/)
  })
})
