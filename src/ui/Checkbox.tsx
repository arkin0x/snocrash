/**
 * Checkbox.tsx - a tick box with ONOSENDAI's look (hud/ui/Checkbox, a Radix
 * checkbox there) and the same props, built on a native input so no new
 * dependency comes with it: `checked`, `onCheckedChange`, `disabled`, `id`
 * for a Field's label, and an accessible name.
 */

import { Check } from 'lucide-react'

interface Props {
  id?: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
  'aria-label'?: string
  className?: string
}

export function Checkbox({ id, checked, disabled, onCheckedChange, className, ...rest }: Props): JSX.Element {
  return (
    <span className={`ui-checkbox${checked ? ' is-checked' : ''}${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`}>
      <input id={id} type="checkbox" className="ui-checkbox__input" checked={checked} disabled={disabled} onChange={(e) => onCheckedChange(e.currentTarget.checked)} aria-label={rest['aria-label']} />
      {checked && <Check className="ui-checkbox__mark" size={12} strokeWidth={3} aria-hidden />}
    </span>
  )
}
