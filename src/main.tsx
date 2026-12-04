import { render } from 'preact'
import './index.css'
import { App } from './app.tsx'
import { startSession } from './state/session'
import { startDocumentSettings } from './ui/prefs'

// Loop 7.1: hydrate the saved career and start writing changes back, before the
// first render — see state/session.ts for why this is not a hook.
startSession()
// Loop 8.8: reduced motion and text size land on <html> before the first paint.
startDocumentSettings()

render(<App />, document.getElementById('app')!)
