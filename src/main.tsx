import { setupErrorReporting } from '@/lib/errorReporting'
import './styles.css'

// The dynamic import keeps React and the router out of the startup module.
// Global error handlers must be ready even if the app bundle fails to load.
const errorHandlers = setupErrorReporting()
void import('./renderApp').then(({ renderApp }) => renderApp(errorHandlers))
