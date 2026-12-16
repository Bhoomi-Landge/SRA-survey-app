import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Cloudflare quick tunnels get a new random name each time, so the whole trycloudflare.com family is allowed.
  server: { host: 'localhost', allowedHosts: ['.trycloudflare.com'] },
});
