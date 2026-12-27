import React, { useState } from 'react'
import { argbToCss, normalizeArgbHex } from '@shared/defaults'

interface Props {
  title?: string
  value: string // #AARRGGBB
  onClose: () => void
  onSelect: (hex: string) => void
}

function splitArgb(hex: string): { rgb: string; a: number } {
  const norm = normalizeArgbHex(hex) || '#FFFFFFFF'
  return { a: parseInt(norm.slice(1, 3), 16), rgb: `#${norm.slice(3, 9)}` }
}

function joinArgb(rgb: string, a: number): string {
  const aa = Math.max(0, Math.min(255, Math.round(a))).toString(16).padStart(2, '0').toUpperCase()
  const clean = rgb.replace(/^#/, '').padEnd(6, '0').slice(0, 6).toUpperCase()
  return `#${aa}${clean}`
}

export function ColorPickerDialog({ title = 'Select Color', value, onClose, onSelect }: Props): React.JSX.Element {
  const init = splitArgb(value)
  const [rgb, setRgb] = useState(init.rgb)
  const [alpha, setAlpha] = useState(init.a)
  const [hex, setHex] = useState(joinArgb(init.rgb, init.a))

  const validHex = normalizeArgbHex(hex)

  const update = (nextRgb: string, nextAlpha: number) => {
    setRgb(nextRgb)
    setAlpha(nextAlpha)
    setHex(joinArgb(nextRgb, nextAlpha))
  }

  return (
    <div className="modal-backdrop" data-modal-open="1" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 320 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>{title}</div>
        <div className="col" style={{ gap: 8 }}>
          <div className="row">
            <input type="color" value={rgb} onChange={(e) => update(e.target.value, alpha)} style={{ width: 64, height: 34, padding: 0, border: 'none' }} />
            <div style={{ flex: 1, height: 34, borderRadius: 4, border: '1px solid #64748b', backgroundImage: 'linear-gradient(45deg,#334155 25%,transparent 25%),linear-gradient(-45deg,#334155 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#334155 75%),linear-gradient(-45deg,transparent 75%,#334155 75%)', backgroundSize: '12px 12px' }}>
              <div style={{ width: '100%', height: '100%', borderRadius: 3, background: argbToCss(validHex || joinArgb(rgb, alpha)) }} />
            </div>
          </div>
          <div className="field-grid">
            <label>Hex (#ARGB)</label>
            <div className="col" style={{ gap: 2 }}>
              <input
                type="text"
                value={hex}
                style={{ borderColor: validHex ? undefined : '#ef4444' }}
                onChange={(e) => {
                  const v = e.target.value
                  setHex(v)
                  const norm = normalizeArgbHex(v)
                  if (norm) {
                    const s = splitArgb(norm)
                    setRgb(s.rgb)
                    setAlpha(s.a)
                  }
                }}
              />
              {!validHex && <span style={{ fontSize: 10, color: '#b91c1c' }}>Use #AARRGGBB or #RRGGBB</span>}
            </div>
            <label>Opacity ({Math.round((alpha / 255) * 100)}%)</label>
            <input type="range" min={0} max={255} value={alpha} onChange={(e) => update(rgb, Number(e.target.value))} />
          </div>
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
            <button className="ui-btn" onClick={onClose}>Cancel</button>
            <button
              className="ui-btn primary"
              disabled={!validHex}
              onClick={() => { if (validHex) onSelect(validHex) }}
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function ColorButton({
  value,
  onChange,
  label,
  showHex = false
}: {
  value: string
  onChange: (hex: string) => void
  label?: string
  showHex?: boolean
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="color-btn-wrap" title={label ? `${label} (${value})` : value} onClick={() => setOpen(true)}>
        <span className="color-swatch" style={{ background: argbToCss(value) }} />
        {showHex && <span className="color-hex-chip">{value.toUpperCase()}</span>}
      </button>
      {open && (
        <ColorPickerDialog
          title={label || 'Select Color'}
          value={value}
          onClose={() => setOpen(false)}
          onSelect={(hex) => {
            setOpen(false)
            onChange(hex)
          }}
        />
      )}
    </>
  )
}
