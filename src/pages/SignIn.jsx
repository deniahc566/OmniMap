/**
 * Sign-in. One field: the password set as OMNIMAP_PASSWORD on the server.
 * The left side shows the product itself, a map drawn by the real renderer.
 */

import React, { useMemo, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { api } from '../io/api.js'
import { BrandMark } from '../components/ui/BrandMark.jsx'
import { Silhouette } from '../components/Silhouette.jsx'
import { createSampleDoc } from '../core/sample.js'
import { computeLayout } from '../core/layout.js'
import { silhouetteFromLayout } from '../core/silhouette.js'

export default function SignIn({ onSignedIn, expired = false }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState(expired ? 'Your session ended. Sign in again to keep working.' : '')
  const [busy, setBusy] = useState(false)

  const art = useMemo(() => {
    try {
      return silhouetteFromLayout(computeLayout(createSampleDoc()))
    } catch {
      return null
    }
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    if (!password) {
      setError('Enter the password.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api.signIn(password)
      onSignedIn()
    } catch (err) {
      setBusy(false)
      if (err.status === 401) setError('Wrong password. Try again, or check OMNIMAP_PASSWORD on the server.')
      else if (err.status === 429) setError(err.message)
      else setError('The server did not answer. Check that OmniMap is running.')
    }
  }

  return (
    <div className="signin">
      <div className="signin__art" aria-hidden="true">
        <div className="signin__brand">
          <BrandMark />
          OmniMap
        </div>
        {art && <Silhouette data={art} padding={60} className="signin__map enter enter--2" />}
        <p className="signin__line enter enter--3">Your maps, on your own server.</p>
      </div>
      <main className="signin__panel">
        <form className="signin__form enter" onSubmit={submit} noValidate>
          <h1 className="signin__title">Sign in to OmniMap</h1>
          <p className="signin__text">This server keeps its maps private. Enter its password to open them.</p>
          <label className="field-label" htmlFor="password">Password</label>
          <input
            id="password"
            className="field signin__field"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => { setPassword(e.target.value); if (error) setError('') }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'password-error' : undefined}
          />
          {error && <p className="field-error" id="password-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn--primary btn--lg btn--block signin__submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
            {!busy && <ArrowRight size={16} />}
          </button>
        </form>
      </main>
    </div>
  )
}
