import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/logs': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/ws': { target: 'ws://127.0.0.1:8000', ws: true },
      '/register': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/token': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      
      // [신규] 칼로리 추정 API 추가
      '/estimate': { target: 'http://127.0.0.1:8000', changeOrigin: true }, 
    }
  }
})