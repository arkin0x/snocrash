/**
 * SearchField.tsx - the search box over a long list (GROUPS, from eight
 * groups up). ONOSENDAI's hud/ui/SearchField.tsx, ported 2026-12-16: the
 * app's own text input with a search icon at its left and a clear ✕ at its
 * right. The ✕ sits over the box, so it coming and going moves nothing.
 * While there is text, Escape clears it first and closes nothing behind it
 * (a key typed into a field is the field's: ui/escape.ts typingIn).
 *
 * Never focused on its own: on a phone that would raise the keyboard over
 * the list before anyone asked to search.
 */

import { Search, X } from 'lucide-react'

/** The words a search looks for: trimmed and lower case, so "Rock " finds "rock 2". */
export function searchKey(query: string): string {
  return query.trim().toLowerCase()
}

/** Whether `text` holds the search's words; an empty search matches everything. */
export function matches(text: string, key: string): boolean {
  return key === '' || text.toLowerCase().includes(key)
}

export function SearchField({ value, onChange, placeholder, label, className }: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  /** What a screen reader hears it as. */
  label: string
  className?: string
}): JSX.Element {
  return (
    <div className={`searchfield ${className ?? ''}`} role="search">
      <Search className="searchfield__icon" size={14} strokeWidth={2.25} aria-hidden />
      <input
        className="avatars__input searchfield__input"
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Enter on a phone's keyboard puts it away; the list is already filtered.
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape' && value !== '') { e.stopPropagation(); onChange('') }
        }}
      />
      {value !== '' && (
        <button type="button" className="searchfield__clear" onClick={() => onChange('')} title="Clear the search" aria-label="Clear the search">
          <X size={14} strokeWidth={2.25} aria-hidden />
        </button>
      )}
    </div>
  )
}
