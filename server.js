import express from 'express';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAuthMiddleware } from './src/auth.js';
import { initDatabase } from './src/db.js';
import { createAuthRoutes } from './src/routes/authRoutes.js';
import { createBooksRoutes } from './src/routes/booksRoutes.js';
import { createLoansRoutes } from './src/routes/loansRoutes.js';
import { createSettingsRoutes } from './src/routes/settingsRoutes.js';
import { createUsersRoutes } from './src/routes/usersRoutes.js';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // ignore on older runtimes
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

export function createApp(dbPath) {
  const db = initDatabase(dbPath);
  const auth = createAuthMiddleware(db);
  const app = express();

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  app.use('/api/auth', createAuthRoutes(db, auth));
  app.use('/api/books', createBooksRoutes(db, auth));
  app.use('/api/users', createUsersRoutes(db, auth));
  app.use('/api/loans', createLoansRoutes(db, auth));
  app.use('/api/settings', createSettingsRoutes(db, auth));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, version: pkg.version });
  });

  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir));

  // SPA fallback for non-API routes
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API uç noktası bulunamadı.' });
    }
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Global error handler
  app.use((err, req, res, next) => {
    console.error('Sunucu hatası:', err);
    res.status(500).json({ error: 'Beklenmeyen bir sunucu hatası oluştu.' });
  });

  return { app, db };
}

// Start server directly when run as main module
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const PORT = parseInt(process.env.PORT, 10) || 3000;
  const { app } = createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lise Kütüphane Yönetim Sistemi http://localhost:${PORT} adresinde çalışıyor.`);
  });
}
