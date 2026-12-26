/** A money figure with its unit set small: the text is the same ("318,420.55 RMB"), only drawn in two sizes. */
export function Money({ text }: { text: string }) {
  const at = text.lastIndexOf(' ')
  if (at < 0) return <>{text}</>
  return (
    <>
      <span className="figure-number">{text.slice(0, at)}</span> <span className="figure-unit">{text.slice(at + 1)}</span>
    </>
  )
}

/** A table figure with its unit set quiet: the text is the same ("318,420.55 RMB"). */
export function Unit({ text }: { text: string }) {
  const m = /^(.*) (RMB|USD)$/.exec(text)
  if (!m) return <>{text}</>
  return (
    <>
      {m[1]} <span className="unit">{m[2]}</span>
    </>
  )
}

/** The class for a figure cell: a loss (the text starts with a minus sign) is drawn in the loss colour; the sign is always in the text too. */
export const lossClass = (text: string): string | undefined => (text.startsWith('-') ? 'neg' : undefined)
