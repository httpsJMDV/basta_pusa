import '../ui/fonts'
import '../ui/theme.css'

import { createRoot } from 'react-dom/client'
import { Diary } from './Diary'

createRoot(document.getElementById('root')!).render(<Diary />)
