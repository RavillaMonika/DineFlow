import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { connectDB } from './server/src/config/db.js';
import { initializeDatabaseData } from './server/src/data/repository.js';
import { initSocketIO } from './server/src/socket/io.js';
import {
  authRoutes,
  menuRoutes,
  customerRoutes,
  kitchenRoutes,
  adminRoutes,
  tableQrRoutes,
} from './server/src/routes/dineflowRoutes.js';
import { notFoundHandler, errorHandler } from './server/src/middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  await connectDB();
  await initializeDatabaseData();

  const app = express();
  const httpServer = http.createServer(app);
  initSocketIO(httpServer);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Minimal public health check (no sensitive presence or staff counts exposed)
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'dineflow-platform-api' });
  });

  // Shared RBAC-protected REST APIs (one backend + one MongoDB database)
  // Exactly THREE dashboards: Customer, Kitchen, Admin
  app.use('/api/auth', authRoutes);
  app.use('/api/menu', menuRoutes);
  app.use('/api/customer', customerRoutes);
  app.use('/api/kitchen', kitchenRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/tables', tableQrRoutes);

  // Unknown API routes (including removed /api/waiter/*) return structured JSON 404
  app.use('/api', notFoundHandler);

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    const srcAssetsDir = path.resolve(__dirname, 'src/assets');
    if (fs.existsSync(srcAssetsDir)) {
      app.use('/src/assets', express.static(srcAssetsDir));
    }
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.use(errorHandler);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[DineFlow] Server + Socket.IO listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[DineFlow] Failed to start server:', err);
  process.exit(1);
});
