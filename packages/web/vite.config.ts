import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Data URIs would need a looser content security policy than the server sends.
  build: { assetsInlineLimit: 0 },
});
