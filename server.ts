import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import path from 'path';
import app, { ensureServerInitialized } from './server/app.js';

const PORT = Number(process.env.PORT) || 3000;

process.on('unhandledRejection', (reason: any) => {
  console.error('[Process] Unhandled promise rejection:', reason?.message || 'erro desconhecido');
});

async function bootstrap() {
  await ensureServerInitialized();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.listen(PORT, '0.0.0.0', () => console.log(`Server running on http://localhost:${PORT}`));
}

bootstrap();
