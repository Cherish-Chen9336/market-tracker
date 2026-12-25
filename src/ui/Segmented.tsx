import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export type SegmentedOption<T extends string> = { value: T; label: string }

type Thumb = { x: number; y: number; w: number; h: number }

/**
 * A soft track of buttons where exactly one is chosen. Each button says whether it is chosen with aria-pressed. The chosen one is told
 * apart by more than colour: a raised, outlined "thumb" behind it and heavier type. The thumb slides to the next choice (150-200 ms;
 * the style sheet switches that off when the device asks for less motion). It is only a picture: it carries no meaning of its own.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className = '',
}: {
  label: string
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  const track = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<Thumb | null>(null)
  const [animate, setAnimate] = useState(false)
  const optionKey = options.map((o) => `${o.value}:${o.label}`).join('|')

  // Place the thumb behind the chosen button, and again whenever the track changes size (text size, window width, a wrapped row).
  useLayoutEffect(() => {
    const el = track.current
    if (!el) return
    const place = () => {
      const chosen = el.querySelector<HTMLElement>('button[aria-pressed="true"]')
      if (!chosen || chosen.offsetWidth === 0) return setThumb(null)
      const next = { x: chosen.offsetLeft, y: chosen.offsetTop, w: chosen.offsetWidth, h: chosen.offsetHeight }
      setThumb((cur) => (cur && cur.x === next.x && cur.y === next.y && cur.w === next.w && cur.h === next.h ? cur : next))
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    // Watch the buttons too: a font that finishes loading or a label that changes can move them without the track changing size.
    observer?.observe(el)
    el.querySelectorAll('button').forEach((b) => observer?.observe(b))
    let gone = false
    document.fonts?.ready.then(() => {
      if (!gone) place()
    })
    window.addEventListener('resize', place)
    return () => {
      gone = true
      observer?.disconnect()
      window.removeEventListener('resize', place)
    }
  }, [value, optionKey])

  // The first placement must not slide in from the corner: switch the slide on only after it.
  useEffect(() => {
    if (thumb && !animate) {
      const frame = requestAnimationFrame(() => setAnimate(true))
      return () => cancelAnimationFrame(frame)
    }
  }, [thumb, animate])

  return (
    <div
      ref={track}
      className={`segmented ${className}`.trim()}
      role="group"
      aria-label={label}
      data-thumb={thumb ? '' : undefined}
      data-animate={animate ? '' : undefined}
    >
      {thumb && <span className="seg-thumb" aria-hidden="true" style={{ transform: `translate(${thumb.x}px, ${thumb.y}px)`, width: thumb.w, height: thumb.h }} />}
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
