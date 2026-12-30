import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'node:fs';
import zlib from 'node:zlib';

const DEV_SERVER_PORT = 5173;
const requestedApiPort = Number(process.env.PORT) || 5174;
const apiPort = requestedApiPort === DEV_SERVER_PORT ? 5174 : requestedApiPort;
if (requestedApiPort === DEV_SERVER_PORT) {
  console.warn(`[vite] PORT is ${DEV_SERVER_PORT}, which is this dev server's own port, so the API proxy would point at itself. Proxying to 5174 instead. Set PORT only when you mean the API.`);
}

function assetManifest(): Plugin {
  return {
    name: 'avatar-asset-manifest',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/')).map((f) => `/${f}`).sort();
      this.emitFile({ type: 'asset', fileName: 'asset-manifest.json', source: JSON.stringify({ files }) });
    },
  };
}

function packedAssets(): Plugin {
  return {
    name: 'avatar-packed-assets',
    apply: 'build',
    writeBundle(options, bundle) {
      for (const name of Object.keys(bundle)) {
        if (!/^assets\/.*\.(js|css|svg|json|wasm)$/.test(name)) continue;
        const file = path.join(options.dir || 'dist', name);
        const body = fs.readFileSync(file);
        if (body.length < 1024) continue;
        const small = zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } });
        if (small.length < body.length) fs.writeFileSync(`${file}.br`, small);
      }
    },
  };
}

export default defineConfig({
  // src/brandJsx puts the company's own names into the texts on every page.
  plugins: [react({ jsxImportSource: '@/brandJsx' }), assetManifest(), packedAssets()],
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
      },
      '/rp': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
      '/pbp': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
      '/f/': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: true },
    },
  },
});
