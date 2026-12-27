export interface ShortcutDef {
  id: string
  key: string
  label: string
}

// Exact BibleShow 5.4 keyboard shortcuts + new Voice PTT binding
export const DEFAULT_SHORTCUTS: ShortcutDef[] = [
  { id: 'help', key: 'F1', label: 'Help' },
  { id: 'prgAdd', key: 'F2', label: 'Add current reference to Program' },
  { id: 'prgLoad', key: 'F3', label: 'Load Program (.prg)' },
  { id: 'prgSave', key: 'F4', label: 'Save Program (.prg)' },
  { id: 'focusRef', key: 'F5', label: 'Focus quick reference box' },
  { id: 'focusSearch', key: 'F6', label: 'Focus search box' },
  { id: 'togglePreview', key: 'F7', label: 'Toggle Preview / Live Monitor' },
  { id: 'listBooks', key: 'F8', label: 'List books in Browser' },
  { id: 'viewRef', key: 'F9', label: 'View / Preview reference' },
  { id: 'showFreeze', key: 'F10', label: 'Show / Freeze / Unfreeze live' },
  { id: 'voicePtt', key: 'F11', label: 'Voice Push-to-Talk' },
  { id: 'exit', key: 'F12', label: 'Exit ScriptureShow' },
  { id: 'hide', key: 'Escape', label: 'Hide scripture / Stop AutoPlay' },
  { id: 'prevVerse', key: 'PageUp', label: 'Previous verse' },
  { id: 'nextVerse', key: 'PageDown', label: 'Next verse' },
  { id: 'nextPrg', key: '+', label: 'Next Program item' },
  { id: 'prevPrg', key: '-', label: 'Previous Program item' }
]
