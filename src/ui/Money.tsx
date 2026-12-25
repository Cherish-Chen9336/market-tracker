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
