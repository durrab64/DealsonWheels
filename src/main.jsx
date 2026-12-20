import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { getAuth } from 'firebase/auth'
import './index.css'
import './styles/foundation.css'

const root = createRoot(document.getElementById('root'))

const renderConfigError = (error) => {
  root.render(
    <div
      style={{
        padding: '2rem',
        color: '#fff',
        background: '#000',
        minHeight: '100vh',
        fontFamily: 'sans-serif',
      }}
    >
      <h1>Configuration error</h1>
      <p>{error.message}</p>
      <p>
        Check your VITE_* environment values. Demo mode never falls back to
        production services.
      </p>
    </div>
  )
}

const start = async () => {
  // Everything is imported dynamically so a rejected demo configuration is
  // caught here and rendered, instead of initializing Firebase services.
  const { resolveEmulatorConfig, connectAuthEmulatorIfConfigured } = await import(
    './firebase/emulators.js'
  )
  const config = resolveEmulatorConfig(import.meta.env)

  const { app } = await import('./firebase/config.js')
  await connectAuthEmulatorIfConfigured(getAuth(app), config)

  const { ensureFunctionsEmulator } = await import('./firebase/functions.js')
  ensureFunctionsEmulator(config)

  const [{ default: App }, { default: ErrorBoundary }] = await Promise.all([
    import('./App.jsx'),
    import('./components/ErrorBoundary.jsx'),
  ])

  root.render(
    <StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  )
}

start().catch(renderConfigError)
