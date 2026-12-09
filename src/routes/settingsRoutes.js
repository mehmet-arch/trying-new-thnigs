import express from 'express';
import { buildSearchText, getSettings, saveSettings, todayIso } from '../db.js';
import { runNetworkDiagnostics } from '../isbnService.js';

function cleanStringList(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const s = String(item || '').trim();
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

export function createSettingsRoutes(db, { requireAuth, requireTeacher }) {
  const router = express.Router();

  router.get('/network-test', requireTeacher, async (req, res) => {
    const checks = await runNetworkDiagnostics();
    res.json({ checks });
  });

  router.get('/', requireAuth, (req, res) => {
    res.json({ settings: getSettings(db) });
  });

  router.put('/', requireTeacher, (req, res) => {
    const body = req.body || {};
    const updates = {};

    if (body.library_name !== undefined) {
      const name = String(body.library_name).trim();
      if (!name) return res.status(400).json({ error: 'Kütüphane adı boş olamaz.' });
      updates.library_name = name;
    }
    if (body.student_loan_days !== undefined) {
      updates.student_loan_days = Math.min(365, Math.max(1, parseInt(body.student_loan_days, 10) || 14));
    }
    if (body.teacher_loan_days !== undefined) {
      updates.teacher_loan_days = Math.min(365, Math.max(1, parseInt(body.teacher_loan_days, 10) || 30));
    }
    if (body.student_max_books !== undefined) {
      updates.student_max_books = Math.min(50, Math.max(1, parseInt(body.student_max_books, 10) || 3));
    }
    if (body.teacher_max_books !== undefined) {
      updates.teacher_max_books = Math.min(100, Math.max(1, parseInt(body.teacher_max_books, 10) || 10));
    }
    if (body.extension_days !== undefined) {
      updates.extension_days = Math.min(90, Math.max(1, parseInt(body.extension_days, 10) || 7));
    }
    if (body.student_can_add_books !== undefined) {
      updates.student_can_add_books = Boolean(body.student_can_add_books);
    }
    if (body.google_books_api_key !== undefined) {
      updates.google_books_api_key = String(body.google_books_api_key || '').trim();
    }
    if (body.categories !== undefined) {
      updates.categories = cleanStringList(body.categories);
    }
    if (body.shelf_numbers !== undefined) {
      updates.shelf_numbers = cleanStringList(body.shelf_numbers);
    }
    if (body.section_words !== undefined) {
      updates.section_words = cleanStringList(body.section_words);
    }
    if (body.classes !== undefined) {
      updates.classes = cleanStringList(body.classes);
    }

    const saved = saveSettings(db, updates);
    res.json({ settings: saved });
  });

  router.get('/stats', requireAuth, (req, res) => {
    const today = todayIso();

    const bookTotals = db
      .prepare('SELECT COUNT(*) AS unique_titles, COALESCE(SUM(quantity), 0) AS total_copies FROM books')
      .get();

    const userTotals = db
      .prepare(
        `SELECT COUNT(*) AS total_users,
                SUM(CASE WHEN user_type = 'Öğrenci' THEN 1 ELSE 0 END) AS student_count,
                SUM(CASE WHEN user_type = 'Öğretmen' THEN 1 ELSE 0 END) AS teacher_count
         FROM users`
      )
      .get();

    const loanTotals = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'odunc' THEN 1 ELSE 0 END) AS active_loans,
           SUM(CASE WHEN status = 'odunc' AND due_date < ? THEN 1 ELSE 0 END) AS overdue_loans,
           SUM(CASE WHEN status = 'iade_edildi' THEN 1 ELSE 0 END) AS returned_loans,
           COUNT(*) AS total_loans
         FROM loaned_books`
      )
      .get(today);

    const topBooks = db
      .prepare(
        `SELECT b.isbn, b.book_name, b.author, b.shelf_number, b.section_word, COUNT(lb.id) AS loan_count
         FROM loaned_books lb
         JOIN books b ON b.isbn = lb.isbn
         GROUP BY b.isbn
         ORDER BY loan_count DESC, b.book_name ASC
         LIMIT 8`
      )
      .all();

    const topReaders = db
      .prepare(
        `SELECT u.school_number, u.first_name, u.last_name, u.class_name, u.user_type, COUNT(lb.id) AS loan_count
         FROM loaned_books lb
         JOIN users u ON u.school_number = lb.school_number
         GROUP BY u.school_number
         ORDER BY loan_count DESC, u.first_name ASC
         LIMIT 8`
      )
      .all();

    const byCategory = db
      .prepare(
        `SELECT CASE WHEN category = '' THEN 'Kategorisiz' ELSE category END AS label,
                COUNT(*) AS titles,
                COALESCE(SUM(quantity), 0) AS copies
         FROM books
         GROUP BY label
         ORDER BY copies DESC
         LIMIT 12`
      )
      .all();

    const bySection = db
      .prepare(
        `SELECT CASE WHEN section_word = '' THEN 'Belirtilmemiş' ELSE section_word END AS label,
                COUNT(*) AS titles,
                COALESCE(SUM(quantity), 0) AS copies
         FROM books
         GROUP BY label
         ORDER BY copies DESC
         LIMIT 12`
      )
      .all();

    const activeLoans = Number(loanTotals.active_loans || 0);
    const totalCopies = Number(bookTotals.total_copies || 0);

    res.json({
      summary: {
        unique_titles: Number(bookTotals.unique_titles || 0),
        total_copies: totalCopies,
        available_copies: Math.max(0, totalCopies - activeLoans),
        total_users: Number(userTotals.total_users || 0),
        student_count: Number(userTotals.student_count || 0),
        teacher_count: Number(userTotals.teacher_count || 0),
        active_loans: activeLoans,
        overdue_loans: Number(loanTotals.overdue_loans || 0),
        returned_loans: Number(loanTotals.returned_loans || 0),
        total_loans: Number(loanTotals.total_loans || 0),
      },
      top_books: topBooks,
      top_readers: topReaders,
      by_category: byCategory,
      by_section: bySection,
    });
  });

  // Full JSON backup (Teacher only)
  router.get('/backup', requireTeacher, (req, res) => {
    const payload = {
      version: 1,
      exported_at: new Date().toISOString(),
      settings: getSettings(db),
      users: db
        .prepare('SELECT school_number, first_name, last_name, gender, class_name, user_type, created_at FROM users')
        .all(),
      books: db
        .prepare(
          'SELECT isbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, created_at FROM books'
        )
        .all(),
      loaned_books: db
        .prepare(
          'SELECT id, school_number, isbn, loan_date, due_date, return_date, shelf_number, section_word, status, loaned_by, returned_by, notes, created_at FROM loaned_books'
        )
        .all(),
    };
    const dateStamp = todayIso();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kutuphane_yedek_${dateStamp}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  // Restore from JSON backup (Teacher only)
  router.post('/restore', requireTeacher, (req, res) => {
    const data = req.body || {};
    if (!Array.isArray(data.users) || !Array.isArray(data.books) || !Array.isArray(data.loaned_books)) {
      return res.status(400).json({ error: 'Geçersiz yedek dosyası formatı.' });
    }

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM loaned_books').run();
      db.prepare('DELETE FROM books').run();
      db.prepare('DELETE FROM users').run();

      const insertUser = db.prepare(`
        INSERT INTO users (school_number, first_name, last_name, gender, class_name, user_type, search_text, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const u of data.users) {
        insertUser.run(
          String(u.school_number),
          String(u.first_name),
          String(u.last_name || '-'),
          u.gender || 'Belirtilmemiş',
          u.class_name || '',
          u.user_type === 'Öğretmen' ? 'Öğretmen' : 'Öğrenci',
          buildSearchText(u.school_number, u.first_name, u.last_name, u.class_name, u.user_type),
          u.created_at || todayIso()
        );
      }

      const insertBook = db.prepare(`
        INSERT INTO books (isbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, search_text, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const b of data.books) {
        insertBook.run(
          String(b.isbn),
          String(b.book_name),
          String(b.barcode || b.isbn),
          String(b.shelf_number || ''),
          String(b.section_word || ''),
          String(b.category || ''),
          String(b.publisher || ''),
          String(b.author || ''),
          Math.max(0, parseInt(b.page_number, 10) || 0),
          Math.max(0, parseInt(b.quantity, 10) || 1),
          String(b.cover_url || ''),
          buildSearchText(b.isbn, b.book_name, b.barcode, b.shelf_number, b.section_word, b.category, b.publisher, b.author),
          b.created_at || todayIso()
        );
      }

      const insertLoan = db.prepare(`
        INSERT INTO loaned_books (school_number, isbn, loan_date, due_date, return_date, shelf_number, section_word, status, loaned_by, returned_by, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of data.loaned_books) {
        insertLoan.run(
          String(l.school_number),
          String(l.isbn),
          String(l.loan_date),
          String(l.due_date),
          l.return_date || null,
          String(l.shelf_number || ''),
          String(l.section_word || ''),
          l.status === 'iade_edildi' ? 'iade_edildi' : 'odunc',
          String(l.loaned_by || ''),
          String(l.returned_by || ''),
          String(l.notes || ''),
          l.created_at || todayIso()
        );
      }

      if (data.settings && typeof data.settings === 'object') {
        saveSettings(db, data.settings);
      }

      db.exec('COMMIT');
      res.json({
        ok: true,
        restored: {
          users: data.users.length,
          books: data.books.length,
          loaned_books: data.loaned_books.length,
        },
      });
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(400).json({ error: 'Geri yükleme başarısız: ' + err.message });
    }
  });

  return router;
}
