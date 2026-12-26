import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Chevron } from './icons.tsx'
import { usePopup } from './usePopup.ts'

export type DropdownOption = { value: string; label: string }

/**
 * A drop-down list for computers: the "select-only combobox" pattern. A button shows the chosen option; Enter, Space, Down or Up open the list; Down, Up, Home and End move
 * the active row; typing letters jumps to a matching row; Enter or Space choose; Escape closes; Tab chooses the active row and moves on. The chosen row is told to screen readers
 * with aria-selected, the active row with aria-activedescendant (focus never leaves the button). The list is fixed to the window, so no card or scroll box clips it.
 * It reports a choice the same way a browser select does: `onChange({ target: { value } })`.
 */
export function Dropdown({ value, options, onChange, label }: { value: string; options: DropdownOption[]; onChange: (e: { target: { value: string } }) => void; label: string }) {
  const id = useId()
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
  const openList = () => {
    setActive(selected)
    setOpen(true)
  }
  const move = (i: number) => {
    const next = Math.max(0, Math.min(options.length - 1, i))
    setActive(next)
    list.current?.children[next]?.scrollIntoView?.({ block: 'nearest' })
  }
  const typeAhead = (ch: string) => {
    window.clearTimeout(typed.current.timer)
    typed.current.text += ch.toLowerCase()
    typed.current.timer = window.setTimeout(() => (typed.current.text = ''), 600)
    const from = open ? active : selected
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
    if (i < 0) return
    if (open) move(i)
    else choose(i)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const k = e.key
    if (!open) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') {
        e.preventDefault()
        openList()
      } else if (k === 'Home') {
        e.preventDefault()
        choose(0)
      } else if (k === 'End') {
        e.preventDefault()
        choose(options.length - 1)
      } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeAhead(k)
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
      setOpen(false)
    } else if (k === 'Tab') {
      choose(active)
      setOpen(false)
    } else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeAhead(k)
  }

  return (
    <span className="control dd" ref={root}>
      <button
        type="button"
        ref={button}
        className="dd-button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={label}
        aria-activedescendant={open ? `${id}-o${active}` : undefined}
        onClick={(e) => {
          e.preventDefault() // the field sits inside a <label>: a click must not be passed on to the button a second time
          if (open) setOpen(false)
          else openList()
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
                onClick={() => {
                  choose(i)
                  setOpen(false)
                  button.current?.focus()
                }}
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
