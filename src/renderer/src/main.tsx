// Lets Pixi run under the page's strict Content-Security-Policy (no eval).
import 'pixi.js/unsafe-eval'
import './overlay.css'

import { createRoot } from 'react-dom/client'
import { Overlay } from './Overlay'

createRoot(document.getElementById('root')!).render(<Overlay />)
