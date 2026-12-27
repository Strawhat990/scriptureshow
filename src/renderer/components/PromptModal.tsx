import React, { useEffect, useRef, useState } from 'react'

interface PromptField {
  key: string
  label: string
  defaultValue: string
  placeholder?: string
}

export function PromptModal({
  title,
  fields,
  onCancel,
  onSubmit
}: {
  title: string
  fields: PromptField[]
  onCancel: () => void
  onSubmit: (values: Record<string, string>) => void
}): React.JSX.Element {
  const [vals, setVals] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const f of fields) init[f.key] = f.defaultValue
    return init
  })
  const firstRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    firstRef.current?.focus()
    firstRef.current?.select()
  }, [])

  return (
    <div className="modal-backdrop" data-modal-open="1" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 380 }}>
        <h3 style={{ margin: '0 0 8px' }}>{title}</h3>
        <form
          className="col"
          style={{ gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault()
            onSubmit(vals)
          }}
        >
          {fields.map((f, idx) => (
            <label key={f.key} className="col" style={{ gap: 3 }}>
              <span className="muted">{f.label}</span>
              <input
                ref={idx === 0 ? firstRef : undefined}
                type="text"
                value={vals[f.key] ?? ''}
                placeholder={f.placeholder}
                onChange={(e) => setVals((prev) => ({ ...prev, [f.key]: e.target.value }))}
              />
            </label>
          ))}
          <div className="row" style={{ justifyContent: 'flex-end', gap: 6, marginTop: 4 }}>
            <button type="button" className="ui-btn" onClick={onCancel}>Cancel</button>
            <button type="submit" className="ui-btn primary">OK</button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function ConfirmModal({
  title,
  message,
  confirmLabel = 'Delete',
  danger = true,
  onCancel,
  onConfirm
}: {
  title: string
  message: string
  confirmLabel?: string
  danger?: boolean
  onCancel: () => void
  onConfirm: () => void
}): React.JSX.Element {
  return (
    <div className="modal-backdrop" data-modal-open="1" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ width: 360 }}>
        <h3 style={{ margin: '0 0 6px' }}>{title}</h3>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 12 }}>{message}</div>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
          <button type="button" className="ui-btn" onClick={onCancel}>Cancel</button>
          <button type="button" className={`ui-btn ${danger ? 'danger' : 'primary'}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
