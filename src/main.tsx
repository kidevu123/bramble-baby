import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles/global.css'
import { clearNotificationsOnOpen } from './lib/push'
import { startUpdateWatch } from './lib/update'
import { captureChild, captureLogHandoff } from './lib/nudges'
import { describeApiError } from './lib/api/client'
import { startConnectionWatch } from './lib/connection'
import { startOutbox } from './lib/outbox'
import { makeQueryClient } from './lib/query-client'
import { keepSavedData, restoreSavedData } from './lib/saved-data'

startUpdateWatch()
// Opening Bramble takes its delivered notifications off the lock screen: what they said is in the app.
clearNotificationsOnOpen()
// A tapped push arrives as `/?log=<kind>`: taken off the address before the router sees it, Home opens that sheet.
captureChild()
captureLogHandoff()

startOutbox(describeApiError)
startConnectionWatch()

const queryClient = makeQueryClient()
// What this phone last read comes back before the first screen, so Bramble opens without a connection too.
void restoreSavedData(queryClient).finally(() => {
  keepSavedData(queryClient)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App queryClient={queryClient} />
    </StrictMode>,
  )
})
