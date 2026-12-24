/**
 * Text for the page's embedded snapshot: JSON that is also a JavaScript expression and can sit safely inside
 * an HTML script tag. Every `<` (so "</script>" can never appear) and the line separators U+2028 and U+2029
 * become one JSON unicode escape each; decoding the result gives back exactly the original data.
 */
export function embedJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}
