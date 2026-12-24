import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Anything defined here ends up readable in the browser, so the key from
  // .env.local is only used by the local dev server and never by a build.
  const devKey = command === 'serve' ? env.GEMINI_API_KEY ?? '' : '';

  return {
    server: { port: 3000 },
    plugins: [react(), tailwindcss()],
    define: { __DEV_GEMINI_API_KEY__: JSON.stringify(devKey) },
  };
});
