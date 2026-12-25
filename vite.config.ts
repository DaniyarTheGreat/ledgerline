import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// The production build gets a strict Content-Security-Policy: no inline script, and the
// only outside origins are Google's sign-in script, the Gmail API, and the AI provider that
// is contacted only when the user turns AI categorization on.
// 'wasm-unsafe-eval' is needed for libsodium's WebAssembly.
// The dev server is left without it because hot reload uses inline scripts.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self' https://gmail.googleapis.com https://accounts.google.com https://api.anthropic.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

function cspPlugin(): Plugin {
  return {
    name: 'ledgerline-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="utf-8" />',
        `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the app from /ledgerline/. Override with BASE=/ for other hosts.
  base: process.env.BASE ?? '/ledgerline/',
  plugins: [react(), cspPlugin()],
  build: { target: 'es2022', sourcemap: false },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 30000 },
});
