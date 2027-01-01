/// <reference types="vitest/config" />
import { createLogger, defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

const SOCKET_CLOSED_CODES = ['ECONNABORTED', 'ECONNRESET', 'EPIPE'];
const logger = createLogger();
const logError = logger.error;
logger.error = (msg, options) => {
  const error = options?.error;
  const code = error && 'code' in error && typeof error.code === 'string' ? error.code : undefined;
  const isWsProxyNoise =
    msg.indexOf('ws proxy socket error') !== -1 || msg.indexOf('ws proxy error') !== -1;
  if (isWsProxyNoise && code && SOCKET_CLOSED_CODES.indexOf(code) !== -1) return;
  logError(msg, options);
};

const CAMERA_GUIDE_PATH = '/nwl-mpt230';

const openCameraGuideIndex: Connect.NextHandleFunction = (req, res, next) => {
  const [path, ...query] = (req.url ?? '').split('?');
  if (path === CAMERA_GUIDE_PATH) {
    res.writeHead(302, { Location: `${CAMERA_GUIDE_PATH}/` }).end();
    return;
  }
  if (path === `${CAMERA_GUIDE_PATH}/`) req.url = [`${path}index.html`, ...query].join('?');
  next();
};

const cameraGuide: Plugin = {
  name: 'camera-guide',
  configureServer: ({ middlewares }) => {
    middlewares.use(openCameraGuideIndex);
  },
  configurePreviewServer: ({ middlewares }) => {
    middlewares.use(openCameraGuideIndex);
  },
};

export default defineConfig({
  customLogger: logger,
  plugins: [react(), cameraGuide],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'validation-vendor': ['zod'],
        },
      },
    },
  },
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'lcov', 'cobertura'],
      reportsDirectory: 'coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/**/*.d.ts'],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
    ...(process.env.CI ? { maxWorkers: 2 } : {}),
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api/talk/ws': { target: 'http://localhost:3000', ws: true, changeOrigin: true },
      '/api': { target: 'http://localhost:3000', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:3000', ws: true, changeOrigin: true },
    },
  },
});
