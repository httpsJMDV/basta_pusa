import '../ui/fonts'
import '../ui/theme.css'

import { createRoot } from 'react-dom/client'
import { Talk } from './Talk'

// The bar floats over the desktop: no paper background behind it.
document.documentElement.classList.add('see-through')

createRoot(document.getElementById('root')!).render(<Talk />)
