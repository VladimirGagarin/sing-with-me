import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  base: '/sing-with-me/',
  plugins: [react()],
  optimizeDeps: {
    exclude: ['@huggingface/transformers'],
  },
})
