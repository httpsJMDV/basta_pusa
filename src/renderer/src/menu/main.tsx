import '../ui/fonts'
import '../ui/theme.css'

import { createRoot } from 'react-dom/client'
import { Menu } from './Menu'

// The menu floats over the desktop: no paper behind its card.
document.documentElement.classList.add('see-through')

createRoot(document.getElementById('root')!).render(<Menu />)
