import express from 'express';
import multer from 'multer';
import { buildSearchText, normalizeQueryTerm, todayIso } from '../db.js';
import {
  exportUsersToXlsxBuffer,
  extractRowsFromUpload,
  generateUsersTemplateBuffer,
  mapUserRows,
  normalizeGender,
  normalizeUserType,
  parseDelimitedText,
} from '../importExport.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

export function createUsersRoutes(db, { requireAuth, requireTeacher }) {
  const router = express.Router();

  router.get('/template', requireAuth, async (req, res) => {
    try {
      const buf = await generateUsersTemplateBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="kullanicilar_sablon.xlsx"');
      res.send(Buffer.from(buf));
    } catch (err) {
      res.status(500).json({ error: 'Şablon oluşturulamadı: ' + err.message });
    }
  });

  router.get('/export', requireAuth, async (req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT u.*, COALESCE(l.active_loans, 0) AS active_loans
           FROM users u
           LEFT JOIN (
             SELECT school_number, COUNT(*) AS active_loans
             FROM loaned_books
             WHERE status = 'odunc'
             GROUP BY school_number
           ) l ON l.school_number = u.school_number
           ORDER BY u.user_type ASC, u.class_name ASC, u.first_name ASC`
        )
        .all();
      const buf = await exportUsersToXlsxBuffer(rows);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="kutuphane_kullanicilar.xlsx"');
      res.send(Buffer.from(buf));
    } catch (err) {
      res.status(500).json({ error: 'Dışa aktarma başarısız: ' + err.message });
    }
  });

  // Lookup by school_number for Loan/Return Desk
  router.get('/lookup/:schoolNumber', requireAuth, (req, res) => {
    const num = String(req.params.schoolNumber || '').trim();
    const user = db.prepare('SELECT * FROM users WHERE school_number = ?').get(num);
    if (!user) {
      return res.status(404).json({ error: 'Bu okul numarasına ait kullanıcı bulunamadı.' });
    }

    const today = todayIso();
    const activeLoans = db
      .prepare(
        `SELECT lb.*, b.book_name, b.author, b.barcode
         FROM loaned_books lb
         JOIN books b ON b.isbn = lb.isbn
         WHERE lb.school_number = ? AND lb.status = 'odunc'
         ORDER BY lb.due_date ASC`
      )
      .all(num)
      .map((l) => ({
        ...l,
        is_overdue: l.due_date < today,
      }));

    res.json({ user, active_loans: activeLoans });
  });

  // Get user's complete loan history
  router.get('/:schoolNumber/loans', requireAuth, (req, res) => {
    const num = String(req.params.schoolNumber || '').trim();
    const user = db.prepare('SELECT * FROM users WHERE school_number = ?').get(num);
    if (!user) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }
    const today = todayIso();
    const loans = db
      .prepare(
        `SELECT lb.*, b.book_name, b.author, b.barcode
         FROM loaned_books lb
         JOIN books b ON b.isbn = lb.isbn
         WHERE lb.school_number = ?
         ORDER BY lb.status DESC, lb.loan_date DESC, lb.id DESC`
      )
      .all(num)
      .map((l) => ({
        ...l,
        is_overdue: l.status === 'odunc' && l.due_date < today,
      }));
    res.json({ user, loans });
  });

  // Paginated, searchable user list
  router.get('/', requireAuth, (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const offset = (page - 1) * limit;

    const q = normalizeQueryTerm(req.query.q || '');
    const user_type = String(req.query.user_type || '').trim();
    const class_name = String(req.query.class_name || '').trim();
    const gender = String(req.query.gender || '').trim();

    const where = [];
    const params = [];

    if (q) {
      const tokens = q.split(' ').filter(Boolean);
      for (const tok of tokens) {
        where.push('u.search_text LIKE ?');
        params.push(`%${tok}%`);
      }
    }
    if (user_type) {
      where.push('u.user_type = ?');
      params.push(user_type);
    }
    if (class_name) {
      where.push('u.class_name = ?');
      params.push(class_name);
    }
    if (gender) {
      where.push('u.gender = ?');
      params.push(gender);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const loanJoin = `
      LEFT JOIN (
        SELECT school_number, COUNT(*) AS active_loans
        FROM loaned_books
        WHERE status = 'odunc'
        GROUP BY school_number
      ) l ON l.school_number = u.school_number
    `;

    const total = db
      .prepare(`SELECT COUNT(*) AS c FROM users u ${whereSql}`)
      .get(...params).c;

    const users = db
      .prepare(
        `SELECT u.school_number, u.first_name, u.last_name, u.gender, u.class_name, u.user_type, u.created_at,
                COALESCE(l.active_loans, 0) AS active_loans
         FROM users u
         ${loanJoin}
         ${whereSql}
         ORDER BY u.user_type ASC, u.class_name ASC, u.first_name ASC, u.last_name ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({
      users,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  });

  // Create user (Teacher only)
  router.post('/', requireTeacher, (req, res) => {
    const u = req.body || {};
    const school_number = String(u.school_number || '').trim();
    const first_name = String(u.first_name || '').trim();
    const last_name = String(u.last_name || '').trim();
    const gender = normalizeGender(u.gender);
    const class_name = String(u.class_name || '').trim();
    const user_type = normalizeUserType(u.user_type, class_name);

    if (!school_number) {
      return res.status(400).json({ error: 'Okul numarası zorunludur.' });
    }
    if (!first_name || !last_name) {
      return res.status(400).json({ error: 'Ad ve soyad zorunludur.' });
    }

    const exists = db
      .prepare('SELECT school_number FROM users WHERE school_number = ?')
      .get(school_number);
    if (exists) {
      return res.status(409).json({ error: 'Bu okul numarasına sahip bir kullanıcı zaten kayıtlı.' });
    }

    const finalClass = class_name || (user_type === 'Öğretmen' ? 'Öğretmen' : '');
    const search_text = buildSearchText(school_number, first_name, last_name, finalClass, user_type);

    db.prepare(
      `INSERT INTO users (school_number, first_name, last_name, gender, class_name, user_type, search_text)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(school_number, first_name, last_name, gender, finalClass, user_type, search_text);

    const created = db.prepare('SELECT * FROM users WHERE school_number = ?').get(school_number);
    res.status(201).json({ user: { ...created, active_loans: 0 } });
  });

  // Update user (Teacher only)
  router.put('/:schoolNumber', requireTeacher, (req, res) => {
    const oldNum = req.params.schoolNumber;
    const existing = db.prepare('SELECT * FROM users WHERE school_number = ?').get(oldNum);
    if (!existing) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    const u = req.body || {};
    const newNum = u.school_number !== undefined ? String(u.school_number).trim() : oldNum;
    const first_name = u.first_name !== undefined ? String(u.first_name).trim() : existing.first_name;
    const last_name = u.last_name !== undefined ? String(u.last_name).trim() : existing.last_name;
    const gender = u.gender !== undefined ? normalizeGender(u.gender) : existing.gender;
    const class_name = u.class_name !== undefined ? String(u.class_name).trim() : existing.class_name;
    const user_type = u.user_type !== undefined ? normalizeUserType(u.user_type, class_name) : existing.user_type;

    if (!newNum || !first_name || !last_name) {
      return res.status(400).json({ error: 'Okul numarası, ad ve soyad boş olamaz.' });
    }

    if (newNum !== oldNum) {
      const clash = db.prepare('SELECT school_number FROM users WHERE school_number = ?').get(newNum);
      if (clash) {
        return res.status(409).json({ error: 'Yeni okul numarası başka bir kullanıcıda kayıtlı.' });
      }
    }

    const search_text = buildSearchText(newNum, first_name, last_name, class_name, user_type);
    db.prepare(
      `UPDATE users
       SET school_number = ?, first_name = ?, last_name = ?, gender = ?, class_name = ?, user_type = ?, search_text = ?
       WHERE school_number = ?`
    ).run(newNum, first_name, last_name, gender, class_name, user_type, search_text, oldNum);

    const updated = db.prepare('SELECT * FROM users WHERE school_number = ?').get(newNum);
    res.json({ user: updated });
  });

  // Delete user (Teacher only)
  router.delete('/:schoolNumber', requireTeacher, (req, res) => {
    const num = req.params.schoolNumber;
    const existing = db.prepare('SELECT school_number FROM users WHERE school_number = ?').get(num);
    if (!existing) {
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }

    const activeLoans = db
      .prepare("SELECT COUNT(*) AS c FROM loaned_books WHERE school_number = ? AND status = 'odunc'")
      .get(num).c;
    if (activeLoans > 0) {
      return res.status(400).json({
        error: `Bu kullanıcının üzerinde ${activeLoans} adet iade edilmemiş kitap var. Önce kitapları iade alın.`,
      });
    }

    const forceHistory = req.query.force === '1';
    const historyCount = db
      .prepare('SELECT COUNT(*) AS c FROM loaned_books WHERE school_number = ?')
      .get(num).c;

    if (historyCount > 0 && !forceHistory) {
      return res.status(409).json({
        error: `Bu kullanıcının ${historyCount} adet geçmiş ödünç kaydı var. Geçmiş kayıtlarla birlikte silmek için onaylayın.`,
        has_history: true,
        history_count: historyCount,
      });
    }

    db.exec('BEGIN');
    try {
      if (historyCount > 0) {
        db.prepare('DELETE FROM loaned_books WHERE school_number = ?').run(num);
      }
      db.prepare('DELETE FROM users WHERE school_number = ?').run(num);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Kullanıcı silinirken hata: ' + err.message });
    }

    res.json({ ok: true });
  });

  // Preview Excel / e-Okul / CSV / Pasted import
  router.post('/import/preview', requireTeacher, upload.single('file'), async (req, res) => {
    try {
      let rawRows = [];
      if (req.file) {
        rawRows = await extractRowsFromUpload(req.file.buffer, req.file.originalname);
      } else if (req.body?.text) {
        rawRows = parseDelimitedText(req.body.text);
      } else {
        return res.status(400).json({ error: 'Lütfen bir Excel/CSV dosyası yükleyin veya tablo verisi yapıştırın.' });
      }

      const defaults = {
        class_name: req.body?.default_class_name || '',
        user_type: req.body?.default_user_type || 'Öğrenci',
      };

      const { items, errors, detectedColumns } = mapUserRows(rawRows, defaults);
      const checkStmt = db.prepare('SELECT school_number FROM users WHERE school_number = ?');
      let existingCount = 0;
      const preview = items.map((item) => {
        const found = checkStmt.get(item.school_number);
        if (found) existingCount++;
        return { ...item, exists: Boolean(found) };
      });

      res.json({
        total: preview.length,
        new_count: preview.length - existingCount,
        existing_count: existingCount,
        detectedColumns,
        errors,
        items: preview,
      });
    } catch (err) {
      res.status(400).json({ error: 'Dosya okunamadı: ' + err.message });
    }
  });

  // Commit bulk user import
  router.post('/import/commit', requireTeacher, (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const duplicateMode = req.body?.duplicate_mode || 'skip'; // 'skip' | 'update'

    if (items.length === 0) {
      return res.status(400).json({ error: 'İçe aktarılacak kullanıcı bulunamadı.' });
    }

    const checkStmt = db.prepare('SELECT school_number FROM users WHERE school_number = ?');
    const insertStmt = db.prepare(`
      INSERT INTO users (school_number, first_name, last_name, gender, class_name, user_type, search_text)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE users
      SET first_name = ?, last_name = ?, gender = ?, class_name = ?, user_type = ?, search_text = ?
      WHERE school_number = ?
    `);

    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];

    db.exec('BEGIN');
    try {
      for (let i = 0; i < items.length; i++) {
        const u = items[i] || {};
        const school_number = String(u.school_number || '').trim();
        const first_name = String(u.first_name || '').trim();
        const last_name = String(u.last_name || '-').trim();
        if (!school_number || !first_name) {
          errors.push(`Kayıt #${i + 1}: Okul numarası veya ad eksik.`);
          continue;
        }
        const gender = normalizeGender(u.gender);
        const class_name = String(u.class_name || '').trim();
        const user_type = normalizeUserType(u.user_type, class_name);
        const finalClass = class_name || (user_type === 'Öğretmen' ? 'Öğretmen' : '');
        const search_text = buildSearchText(school_number, first_name, last_name, finalClass, user_type);

        const existing = checkStmt.get(school_number);
        if (!existing) {
          insertStmt.run(school_number, first_name, last_name, gender, finalClass, user_type, search_text);
          inserted++;
        } else if (duplicateMode === 'update') {
          updateStmt.run(first_name, last_name, gender, finalClass, user_type, search_text, school_number);
          updated++;
        } else {
          skipped++;
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Toplu kullanıcı kaydı sırasında hata: ' + err.message });
    }

    res.json({ inserted, updated, skipped, errors });
  });

  return router;
}
