import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare()
  ],
  build: {
    target: 'es2024',
    minify: 'esbuild',
    sourcemap: true,
    assetsInlineLimit: 0
  },
  server: {
    port: 8787
  }
});