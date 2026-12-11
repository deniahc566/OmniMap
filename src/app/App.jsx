/**
 * Start-up and routing. Asks the page's origin whether an OmniMap server is
 * behind it: if so maps live there (and sign-in may be needed); if not, the
 * app runs on its own with maps in this browser.
 */

import React, { useCallback, useEffect, useState } from 'react'
import { api } from '../io/api.js'
import { useServer } from '../io/repo.js'
import { setSignedOutHandler } from '../store/sync.js'
import { prepareMapFont } from '../io/fonts.js'
import { useRoute, navigate } from './router.js'
import { BrandMark } from '../components/ui/BrandMark.jsx'
import Toast from '../components/Toast.jsx'
import Library from '../pages/Library.jsx'
import Editor from '../pages/Editor.jsx'
import SignIn from '../pages/SignIn.jsx'

export default function App() {
  const route = useRoute()
  /** null while starting; then { mode, auth, authed } */
  const [session, setSession] = useState(null)
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    let live = true
    Promise.all([api.health(), prepareMapFont()]).then(([health]) => {
      if (!live) return
      if (health) {
        useServer()
        setSession({ mode: 'server', auth: health.auth, authed: health.authed })
      } else {
        setSession({ mode: 'local', auth: false, authed: true })
      }
    })
    return () => { live = false }
  }, [])

  const signOut = useCallback(async ({ expired: wasExpired = false } = {}) => {
    if (!wasExpired) await api.signOut().catch(() => {})
    setExpired(wasExpired)
    setSession((s) => (s ? { ...s, authed: false } : s))
  }, [])

  useEffect(() => {
    setSignedOutHandler(() => signOut({ expired: true }))
  }, [signOut])

  if (!session) {
    return (
      <div className="boot" aria-busy="true">
        <div className="boot__inner">
          <BrandMark className="boot__mark" />
          <span>Opening OmniMap</span>
        </div>
      </div>
    )
  }

  if (session.auth && !session.authed) {
    return (
      <SignIn
        expired={expired}
        onSignedIn={() => {
          setExpired(false)
          setSession((s) => ({ ...s, authed: true }))
          if (route.name !== 'map') navigate('/', { replace: true })
        }}
      />
    )
  }

  return (
    <>
      {route.name === 'map'
        ? <Editor key={route.id} id={route.id} auth={session.auth} onSignOut={signOut} />
        : <Library auth={session.auth} onSignOut={signOut} />}
      <Toast />
    </>
  )
}
