import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        // 127.0.0.1, not localhost: Node resolves localhost to ::1 first, but uvicorn listens on IPv4 only by default
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:9000',
        changeOrigin: true,
        secure: false,
      },
      // ML endpoints (upload/analysis/ranking/evaluation/reports/settings) live at the backend root
      '/ml': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:9000',
        changeOrigin: true,
        secure: false,
        rewrite: (p) => p.replace(/^\/ml/, ''),
      },
    },
  },
});
