import { loadEnv, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { basePath } from './shared/base-path.js';

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  const base = basePath(process.env.MASSLINK_BASE_PATH);
  return {
    base,
    plugins: [react(), {
      name: 'masslink-api',
      async configureServer(server) {
        const { api } = await import('./server/api.js');
        server.middlewares.use(base === '/' ? '/' : base.slice(0, -1), (req, res, next) => api(req, res, next, base));
      },
    }],
    server: { port: 5173 },
  };
});
