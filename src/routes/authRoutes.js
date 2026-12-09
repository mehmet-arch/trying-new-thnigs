import express from 'express';
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  getSessionAccount,
  hashPassword,
  setSessionCookie,
  verifyPassword,
} from '../auth.js';
import { getSettings, STUDENT_USERNAME } from '../db.js';

export function createAuthRoutes(db, { requireAuth, requireTeacher }) {
  const router = express.Router();

  router.post('/login', (req, res) => {
    const rawUsername = String(req.body?.username || '').trim().normalize('NFC');
    const password = String(req.body?.password || '');

    if (!rawUsername || !password) {
      return res.status(400).json({ error: 'Kullanıcı adı ve şifre gereklidir.' });
    }

    const account = db
      .prepare('SELECT id, username, password_hash, display_name, role FROM accounts WHERE username = ?')
      .get(rawUsername);

    if (!account || !verifyPassword(password, account.password_hash)) {
      return res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
    }

    const session = createSession(db, account.id);
    setSessionCookie(res, session.token);

    return res.json({
      account: {
        id: account.id,
        username: account.username,
        display_name: account.display_name,
        role: account.role,
      },
      settings: getSettings(db),
    });
  });

  router.post('/logout', (req, res) => {
    const account = getSessionAccount(db, req);
    if (account?.token) {
      deleteSession(db, account.token);
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    const account = getSessionAccount(db, req);
    const settings = getSettings(db);
    if (!account) {
      return res.json({
        authenticated: false,
        library_name: settings.library_name,
        student_username: STUDENT_USERNAME,
      });
    }
    return res.json({
      authenticated: true,
      account: {
        id: account.id,
        username: account.username,
        display_name: account.display_name,
        role: account.role,
      },
      settings,
    });
  });

  // Teacher-only account management
  router.get('/accounts', requireTeacher, (req, res) => {
    const rows = db
      .prepare(
        'SELECT id, username, display_name, role, created_at FROM accounts ORDER BY role DESC, username ASC'
      )
      .all();
    res.json({ accounts: rows });
  });

  router.post('/accounts/teacher', requireTeacher, (req, res) => {
    const username = String(req.body?.username || '').trim().normalize('NFC');
    const display_name = String(req.body?.display_name || '').trim();
    const password = String(req.body?.password || '');

    if (!username || username.length < 3) {
      return res.status(400).json({ error: 'Kullanıcı adı en az 3 karakter olmalıdır.' });
    }
    if (username === STUDENT_USERNAME) {
      return res.status(400).json({ error: 'Bu kullanıcı adı nöbetçi öğrenci hesabına ayrılmıştır.' });
    }
    if (!display_name) {
      return res.status(400).json({ error: 'Öğretmen adı soyadı gereklidir.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Şifre en az 6 karakter olmalıdır.' });
    }

    const exists = db.prepare('SELECT id FROM accounts WHERE username = ?').get(username);
    if (exists) {
      return res.status(409).json({ error: 'Bu kullanıcı adı zaten kayıtlı.' });
    }

    const result = db
      .prepare(
        "INSERT INTO accounts (username, password_hash, display_name, role) VALUES (?, ?, ?, 'teacher')"
      )
      .run(username, hashPassword(password), display_name);

    return res.status(201).json({
      account: {
        id: Number(result.lastInsertRowid),
        username,
        display_name,
        role: 'teacher',
      },
    });
  });

  router.put('/accounts/:id/password', requireTeacher, (req, res) => {
    const id = Number(req.params.id);
    const password = String(req.body?.password || '');
    const display_name = req.body?.display_name ? String(req.body.display_name).trim() : null;

    if (password && password.length < 4) {
      return res.status(400).json({ error: 'Yeni şifre en az 4 karakter olmalıdır.' });
    }

    const target = db.prepare('SELECT id, username, role FROM accounts WHERE id = ?').get(id);
    if (!target) {
      return res.status(404).json({ error: 'Hesap bulunamadı.' });
    }

    if (password) {
      db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(
        hashPassword(password),
        id
      );
      // Invalidate old sessions for that account if it is not the current teacher
      if (target.id !== req.account.id) {
        db.prepare('DELETE FROM sessions WHERE account_id = ?').run(id);
      }
    }
    if (display_name && target.role === 'teacher') {
      db.prepare('UPDATE accounts SET display_name = ? WHERE id = ?').run(display_name, id);
    }

    return res.json({ ok: true });
  });

  router.delete('/accounts/:id', requireTeacher, (req, res) => {
    const id = Number(req.params.id);
    const target = db.prepare('SELECT id, role FROM accounts WHERE id = ?').get(id);
    if (!target) {
      return res.status(404).json({ error: 'Hesap bulunamadı.' });
    }
    if (target.role === 'student') {
      return res.status(400).json({ error: 'Nöbetçi öğrenci hesabı silinemez.' });
    }
    if (target.id === req.account.id) {
      return res.status(400).json({ error: 'Kendi aktif öğretmen hesabınızı silemezsiniz.' });
    }
    const teacherCount = db
      .prepare("SELECT COUNT(*) AS c FROM accounts WHERE role = 'teacher'")
      .get().c;
    if (teacherCount <= 1) {
      return res.status(400).json({ error: 'Sistemde en az bir öğretmen hesabı kalmalıdır.' });
    }

    db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
    return res.json({ ok: true });
  });

  // Also allow logged-in teacher to change own password easily
  router.post('/change-own-password', requireAuth, (req, res) => {
    if (req.account.role !== 'teacher') {
      return res.status(403).json({ error: 'Nöbetçi öğrenci şifresi yalnızca öğretmen tarafından değiştirilebilir.' });
    }
    const currentPassword = String(req.body?.current_password || '');
    const newPassword = String(req.body?.new_password || '');
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Yeni şifre en az 6 karakter olmalıdır.' });
    }
    const row = db.prepare('SELECT password_hash FROM accounts WHERE id = ?').get(req.account.id);
    if (!verifyPassword(currentPassword, row.password_hash)) {
      return res.status(400).json({ error: 'Mevcut şifre hatalı.' });
    }
    db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      req.account.id
    );
    return res.json({ ok: true });
  });

  return router;
}
