import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-nfce-api',
      configureServer(server) {
        server.middlewares.use('/api/nfce', async (req, res) => {
          try {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            const rawBody = Buffer.concat(chunks).toString('utf-8');
            const parsedUrl = new URL(req.url || '/', 'http://localhost');
            const nfceModulePath = './api/nfce.js';
            const { default: handler } = await import(/* @vite-ignore */ nfceModulePath) as {
              default: (req: unknown, res: unknown) => Promise<void>;
            };

            const fakeReq = {
              method: req.method || 'GET',
              body: rawBody ? JSON.parse(rawBody) : {},
              query: Object.fromEntries(parsedUrl.searchParams.entries())
            };

            const fakeRes = {
              setHeader: (k: string, v: string) => res.setHeader(k, v),
              status: (code: number) => {
                res.statusCode = code;
                return fakeRes;
              },
              json: (payload: unknown) => {
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify(payload));
              },
              end: () => res.end()
            };

            await handler(fakeReq, fakeRes);
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({
              success: false,
              error: err instanceof Error ? err.message : 'Erro no proxy local /api/nfce'
            }));
          }
        });
      }
    }
  ]
});
