import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/instrument-sans/wght.css'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/inter/wght-italic.css'
import '@fontsource/dm-mono/400.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/app.css'
import { applyAppearance } from './app/prefs.js'
import App from './app/App.jsx'

applyAppearance()

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
