import { Children, isValidElement, useEffect, useId, useRef, useState, type ChangeEvent, type ComponentProps, type ReactElement, type ReactNode } from 'react'
import { DatePicker } from './DatePicker.tsx'
import { Dropdown, type DropdownOption } from './Dropdown.tsx'
import { CalendarIcon, Chevron } from './icons.tsx'

const FINE = '(pointer: fine)'
const COARSE = '(pointer: coarse)'

const wantsOwn = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(FINE).matches && !window.matchMedia(COARSE).matches

/**
 * True where the page draws its own drop-down list and calendar: a device whose main pointer is precise (a mouse or a trackpad).
 * A phone or tablet (a coarse main pointer), a device that does not say, and a browser without `matchMedia` keep the browser's own select and date field,
 * whose pickers are the best ones on a touch screen. The choice is made before the first drawing and follows the device if its pointer changes.
 * `id` is the id of the control: if focus is on it (or inside its calendar or list) at the moment of a change, focus is put on the control that replaces it.
 */
export function useOwnControls(id?: string): boolean {
  const [own, setOwn] = useState(wantsOwn)
  const keepFocus = useRef(false)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const lists = [window.matchMedia(FINE), window.matchMedia(COARSE)]
    const update = () => {
      const next = wantsOwn()
      const at = document.activeElement
      keepFocus.current = !!id && !!at && (at.id === id || !!at.closest(`[data-ctl="${id}"]`))
      setOwn(next)
    }
    for (const l of lists) l.addEventListener?.('change', update)
    update()
    return () => {
      for (const l of lists) l.removeEventListener?.('change', update)
    }
  }, [id])
  useEffect(() => {
    if (keepFocus.current && id) {
      keepFocus.current = false
      document.getElementById(id)?.focus()
    }
  }, [own, id])
  return own
}

/** A visible label and the control it names, side by side (not nested: a label that wrapped the control would also be read out with the list, the button and the pop-up inside it). */
export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  )
}

type SelectProps = Omit<ComponentProps<'select'>, 'onChange' | 'value' | 'id'> & { value: string; onChange: (e: { target: { value: string } }) => void; label: string; id?: string; children: ReactNode }

/** The options a select was given as <option> children. */
function optionsOf(children: ReactNode): DropdownOption[] {
  const out: DropdownOption[] = []
  for (const child of Children.toArray(children)) {
    if (!isValidElement(child)) continue
    const props = (child as ReactElement<{ value?: string; children?: ReactNode }>).props
    const text = Children.toArray(props.children).join('')
    out.push({ value: props.value ?? text, label: text })
  }
  return out
}

/**
 * A choice from a short list. On a computer it is our own drop-down (`Dropdown`); on a touch device the browser's own select, with our arrow drawn over its right end.
 * Both report the choice as `onChange({ target: { value } })`, so the screens use it exactly as they used a select. `label` names the control for screen readers;
 * with `id` (from `Field`) a visible label already names it.
 */
export function Select({ children, label, onChange, value, id: given, ...rest }: SelectProps) {
  const spare = useId()
  const id = given ?? spare
  const own = useOwnControls(id)
  if (own) return <Dropdown id={id} labelled={given !== undefined} value={value} options={optionsOf(children)} onChange={onChange} label={label} />
  return (
    <span className="control" data-ctl={id}>
      <select {...rest} id={id} aria-label={given ? undefined : label} value={value} onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e)}>
        {children}
      </select>
      <Chevron />
    </span>
  )
}

type DateProps = { value: string; min?: string; max?: string; onChange: (e: { target: { value: string } }) => void; label: string; id?: string }

/**
 * A day. On a computer: a typing field with a calendar button (`DatePicker`). On a touch device the browser's own date field (its calendar or wheel is the best there),
 * with our calendar icon drawn over the browser's where the browser has a clickable one.
 */
export function DateInput({ value, min, max, onChange, label, id: given }: DateProps) {
  const spare = useId()
  const id = given ?? spare
  const own = useOwnControls(id)
  if (own) return <DatePicker id={id} labelled={given !== undefined} value={value} min={min} max={max} onChange={onChange} label={label} />
  return (
    <span className="control" data-ctl={id}>
      <input type="date" id={id} aria-label={given ? undefined : label} value={value} min={min} max={max} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e)} />
      <CalendarIcon />
    </span>
  )
}
