import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Chevron } from './icons.tsx'
import { swallowDoubleClick, usePopup } from './usePopup.ts'

export type DropdownOption = { value: string; label: string }

/**
 * A drop-down list for computers: the "select-only combobox" pattern. A button shows the chosen option. When the list is closed, Down, Up, Alt+Down, Enter, Space, Home, End
 * and any letter OPEN it (a letter or Home or End also moves the active row); nothing is chosen yet. With it open, Down, Up, Home, End and letters move the active row,
 * Enter or Space (or a click) choose it, Tab chooses it and moves on, Escape closes without choosing. So looking through the list never changes the value.
 * The chosen row is told to screen readers with aria-selected, the active row with aria-activedescendant (focus never leaves the button).
 * The list is fixed to the window, so no card or scroll box clips it. An Escape the list handles goes no further (a panel around it stays open).
 * It reports a choice the same way a browser select does: `onChange({ target: { value } })`.
 * `labelled` is true when a visible `<label htmlFor={id}>` elsewhere names the button; otherwise `label` names it. The button keeps `id` so focus can be found again.
 */
export function Dropdown({ value, options, onChange, label, id: given, labelled = false }: { value: string; options: DropdownOption[]; onChange: (e: { target: { value: string } }) => void; label: string; id?: string; labelled?: boolean }) {
  const own = useId()
  const id = given ?? own
  const root = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const selected = Math.max(0, options.findIndex((o) => o.value === value))
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(selected)
  const typed = useRef({ text: '', timer: 0 })
  const style = usePopup(button, popup, root, open, () => setOpen(false))

  const choose = (i: number) => {
    const o = options[i]
    if (o && o.value !== value) onChange({ target: { value: o.value } })
  }
  const show = (i: number) => {
    setActive(i)
    setOpen(true)
  }
  const move = (i: number) => setActive(Math.max(0, Math.min(options.length - 1, i)))
  // The active row stays in view: when the list opens and whenever the keys move it.
  useEffect(() => {
    if (open) (list.current?.children[active] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active, style.visibility])
  const match = (ch: string, from: number): number => {
    window.clearTimeout(typed.current.timer)
    typed.current.text += ch.toLowerCase()
    typed.current.timer = window.setTimeout(() => (typed.current.text = ''), 600)
    const n = options.length
    const find = (text: string) => {
      for (let s = 1; s <= n; s++) {
        const j = (from + s) % n
        if (options[j].label.toLowerCase().startsWith(text)) return j
      }
      return -1
    }
    let i = find(typed.current.text)
    if (i < 0 && typed.current.text.length > 1) {
      typed.current.text = ch.toLowerCase()
      i = find(typed.current.text)
    }
    return i
  }
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const k = e.key
    const letter = k.length === 1 && k !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey
    if (!open) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') {
        e.preventDefault()
        show(selected)
      } else if (k === 'Home' || k === 'End') {
        e.preventDefault()
        show(k === 'Home' ? 0 : options.length - 1)
      } else if (letter) {
        const i = match(k, selected)
        show(i < 0 ? selected : i)
      }
      return
    }
    if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Home' || k === 'End') {
      e.preventDefault()
      move(k === 'ArrowDown' ? active + 1 : k === 'ArrowUp' ? active - 1 : k === 'Home' ? 0 : options.length - 1)
    } else if (k === 'Enter' || k === ' ') {
      e.preventDefault()
      choose(active)
      setOpen(false)
    } else if (k === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    } else if (k === 'Tab') {
      choose(active)
      setOpen(false)
    } else if (letter) {
      const i = match(k, active)
      if (i >= 0) move(i)
    }
  }

  return (
    <span className="control dd" ref={root} data-ctl={id}>
      <button
        type="button"
        ref={button}
        id={id}
        className="dd-button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={labelled ? undefined : label}
        aria-activedescendant={open ? `${id}-o${active}` : undefined}
        onClick={(e) => {
          e.preventDefault()
          if (open) setOpen(false)
          else show(selected)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      >
        <span className="dd-value">{options[selected]?.label}</span>
        <Chevron />
      </button>
      {open && (
        <div className="pop" ref={popup} style={style} onMouseDown={(e) => e.preventDefault()} onClick={(e) => e.preventDefault()}>
          <ul className="listbox" role="listbox" id={`${id}-list`} aria-label={label} ref={list}>
            {options.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-o${i}`}
                role="option"
                aria-selected={i === selected}
                className={i === active ? 'is-active' : undefined}
                onMouseMove={() => i !== active && setActive(i)}
                onClick={(e) => {
                  // The list is closed by this click; a second click of a quick double click must not reach what lies under it.
                  e.stopPropagation()
                  swallowDoubleClick()
                  choose(i)
                  setOpen(false)
                  button.current?.focus()
                }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                {o.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  )
}
