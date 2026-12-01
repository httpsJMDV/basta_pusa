import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        // The see-through overlay (index), "Meet your pet" (setup) and the diary.
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          setup: resolve(__dirname, 'src/renderer/setup.html'),
          diary: resolve(__dirname, 'src/renderer/diary.html'),
          talk: resolve(__dirname, 'src/renderer/talk.html'),
          menu: resolve(__dirname, 'src/renderer/menu.html')
        }
      }
    }
  }
})
