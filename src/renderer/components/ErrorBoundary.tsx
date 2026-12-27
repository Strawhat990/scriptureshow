import React from 'react'

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode; label?: string }, State> {
  public state: State = { hasError: false, message: '' }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || String(error) }
  }

  public componentDidCatch(error: Error): void {
    console.error(`[ErrorBoundary:${this.props.label || 'App'}]`, error)
  }

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            width: '100%',
            height: '100%',
            padding: 16,
            background: '#0f172a',
            color: '#f8fafc',
            textAlign: 'center',
            fontSize: 12
          }}
        >
          <b style={{ color: '#fca5a5' }}>{this.props.label || 'ScriptureShow'} recovered from an error</b>
          <span style={{ color: '#94a3b8', maxWidth: 420 }}>{this.state.message}</span>
          <button
            className="ui-btn primary"
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            Reload View
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
