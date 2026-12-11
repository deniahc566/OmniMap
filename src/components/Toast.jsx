import React from 'react'
import { Check, AlertCircle } from 'lucide-react'
import { useStore } from '../store/useStore.js'

export default function Toast() {
  const toast = useStore((s) => s.toast)
  if (!toast) return null
  const error = toast.tone === 'error'
  return (
    <div className={`toast ${error ? 'toast--error' : ''} ${toast.action ? '' : 'toast--plain'}`} role={error ? 'alert' : 'status'}>
      {error ? <AlertCircle size={16} /> : <Check size={16} />}
      <span>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            useStore.getState().dismissToast()
            toast.action.run()
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  )
}
