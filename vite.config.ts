import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Wispbyte server address from online.config.json → allowed in connect-src (WebSocket). */
function serverOrigin(): string {
  try {
    const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, "online.config.json"), "utf8")).serverUrl as string;
    const u = new URL(String(raw).trim().replace(/^http/i, "ws"));
    return `wss://${u.host}`;
  } catch {
    return "";
  }
}

/**
 * Content-Security-Policy for production builds (web, Android, Windows).
 * The app is 100 % local: it may only load its own files, run its own WebAssembly
 * (Stockfish), ask GitHub Pages for `version.json` (update check) and talk to your own game server (online.config.json).
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'none'",
  `connect-src 'self' https://*.github.io ${serverOrigin()}`.trim(),
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function securityPolicy(): Plugin {
  return {
    name: "unbeaten-security-policy",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "<head>",
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="no-referrer" />`,
      );
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), securityPolicy()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
