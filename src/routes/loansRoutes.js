import express from 'express';
import { addDaysIso, getSettings, normalizeQueryTerm, todayIso } from '../db.js';
import { exportLoansToXlsxBuffer } from '../importExport.js';
import { normalizeIsbn } from '../isbnService.js';

function diffDays(fromIso, toIso) {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86400000);
}

export function createLoansRoutes(db, { requireAuth }) {
  const router = express.Router();

  // Export loans to Excel
  router.get('/export', requireAuth, async (req, res) => {
    try {
      const today = todayIso();
      const rows = db
        .prepare(
          `SELECT lb.*, u.first_name, u.last_name, u.class_name, u.user_type,
                  b.book_name, b.author, b.barcode
           FROM loaned_books lb
           JOIN users u ON u.school_number = lb.school_number
           JOIN books b ON b.isbn = lb.isbn
           ORDER BY lb.status DESC, lb.due_date ASC, lb.id DESC`
        )
        .all()
        .map((r) => ({
          ...r,
          is_overdue: r.status === 'odunc' && r.due_date < today,
        }));
      const buf = await exportLoansToXlsxBuffer(rows);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="kutuphane_odunc_kayitlari.xlsx"');
      res.send(Buffer.from(buf));
    } catch (err) {
      res.status(500).json({ error: 'Dışa aktarma başarısız: ' + err.message });
    }
  });

  // Lookup active loans by ISBN, barcode, or school_number (for rapid Return desk)
  router.get('/lookup-active', requireAuth, (req, res) => {
    const raw = String(req.query.q || '').trim();
    if (!raw) {
      return res.json({ loans: [] });
    }
    const cleaned = normalizeIsbn(raw);
    const norm = normalizeQueryTerm(raw);
    const today = todayIso();

    const rows = db
      .prepare(
        `SELECT lb.*, u.first_name, u.last_name, u.class_name, u.user_type,
                b.book_name, b.author, b.barcode
         FROM loaned_books lb
         JOIN users u ON u.school_number = lb.school_number
         JOIN books b ON b.isbn = lb.isbn
         WHERE lb.status = 'odunc'
           AND (
             lb.isbn = ? OR lb.isbn = ?
             OR b.barcode = ? OR b.barcode = ?
             OR lb.school_number = ?
             OR b.search_text LIKE ?
             OR u.search_text LIKE ?
           )
         ORDER BY lb.due_date ASC
         LIMIT 25`
      )
      .all(raw, cleaned, raw, cleaned, raw, `%${norm}%`, `%${norm}%`)
      .map((r) => ({
        ...r,
        is_overdue: r.due_date < today,
        overdue_days: r.due_date < today ? diffDays(r.due_date, today) : 0,
      }));

    res.json({ loans: rows });
  });

  // Paginated list of loans
  router.get('/', requireAuth, (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const offset = (page - 1) * limit;

    const status = String(req.query.status || 'active').trim(); // active | overdue | returned | all
    const q = normalizeQueryTerm(req.query.q || '');
    const today = todayIso();

    const where = [];
    const params = [];

    if (status === 'active') {
      where.push("lb.status = 'odunc'");
    } else if (status === 'overdue') {
      where.push("lb.status = 'odunc' AND lb.due_date < ?");
      params.push(today);
    } else if (status === 'returned') {
      where.push("lb.status = 'iade_edildi'");
    }

    if (q) {
      const tokens = q.split(' ').filter(Boolean);
      for (const tok of tokens) {
        where.push('(u.search_text LIKE ? OR b.search_text LIKE ? OR lb.shelf_number LIKE ? OR lb.section_word LIKE ?)');
        params.push(`%${tok}%`, `%${tok}%`, `%${tok}%`, `%${tok}%`);
      }
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const fromJoin = `
      FROM loaned_books lb
      JOIN users u ON u.school_number = lb.school_number
      JOIN books b ON b.isbn = lb.isbn
    `;

    const total = db.prepare(`SELECT COUNT(*) AS c ${fromJoin} ${whereSql}`).get(...params).c;

    const loans = db
      .prepare(
        `SELECT lb.*, u.first_name, u.last_name, u.class_name, u.user_type,
                b.book_name, b.author, b.barcode
         ${fromJoin}
         ${whereSql}
         ORDER BY
           CASE WHEN lb.status = 'odunc' AND lb.due_date < ? THEN 0
                WHEN lb.status = 'odunc' THEN 1
                ELSE 2 END ASC,
           lb.due_date ASC,
           lb.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, today, limit, offset)
      .map((r) => ({
        ...r,
        is_overdue: r.status === 'odunc' && r.due_date < today,
        overdue_days: r.status === 'odunc' && r.due_date < today ? diffDays(r.due_date, today) : 0,
        days_remaining: r.status === 'odunc' ? diffDays(today, r.due_date) : 0,
      }));

    res.json({
      loans,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  });

  // Create a loan (remembers shelf_number and section_word at loan time!)
  router.post('/', requireAuth, (req, res) => {
    const body = req.body || {};
    const school_number = String(body.school_number || '').trim();
    const rawBookCode = String(body.isbn || body.book_code || '').trim();
    const cleanedCode = normalizeIsbn(rawBookCode);
    const notes = String(body.notes || '').trim();

    if (!school_number || !rawBookCode) {
      return res.status(400).json({ error: 'Okul numarası ve kitap ISBN/barkodu gereklidir.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE school_number = ?').get(school_number);
    if (!user) {
      return res.status(404).json({ error: `"${school_number}" okul numaralı kullanıcı bulunamadı.` });
    }

    const book = db
      .prepare('SELECT * FROM books WHERE isbn = ? OR isbn = ? OR barcode = ? OR barcode = ? LIMIT 1')
      .get(rawBookCode, cleanedCode, rawBookCode, cleanedCode);
    if (!book) {
      return res.status(404).json({ error: `"${rawBookCode}" ISBN/barkodlu kitap bulunamadı.` });
    }

    const settings = getSettings(db);
    const activeBookLoans = db
      .prepare("SELECT COUNT(*) AS c FROM loaned_books WHERE isbn = ? AND status = 'odunc'")
      .get(book.isbn).c;

    if (activeBookLoans >= book.quantity) {
      return res.status(400).json({
        error: `"${book.book_name}" kitabının tüm kopyaları (${book.quantity}/${book.quantity}) şu anda ödünçte.`,
      });
    }

    const alreadyHasSame = db
      .prepare(
        "SELECT id FROM loaned_books WHERE school_number = ? AND isbn = ? AND status = 'odunc'"
      )
      .get(user.school_number, book.isbn);
    if (alreadyHasSame) {
      return res.status(400).json({
        error: `${user.first_name} ${user.last_name} bu kitabı zaten ödünç almış ve henüz iade etmemiş.`,
      });
    }

    const activeUserLoans = db
      .prepare("SELECT COUNT(*) AS c FROM loaned_books WHERE school_number = ? AND status = 'odunc'")
      .get(user.school_number).c;
    const maxBooks =
      user.user_type === 'Öğretmen'
        ? Number(settings.teacher_max_books || 10)
        : Number(settings.student_max_books || 3);

    if (activeUserLoans >= maxBooks) {
      return res.status(400).json({
        error: `${user.first_name} ${user.last_name} en fazla kitap sınırına (${activeUserLoans}/${maxBooks}) ulaşmış.`,
      });
    }

    const defaultDays =
      user.user_type === 'Öğretmen'
        ? Number(settings.teacher_loan_days || 30)
        : Number(settings.student_loan_days || 14);

    const loan_date = body.loan_date && /^\d{4}-\d{2}-\d{2}$/.test(body.loan_date)
      ? body.loan_date
      : todayIso();

    let due_date;
    if (body.due_date && /^\d{4}-\d{2}-\d{2}$/.test(body.due_date)) {
      due_date = body.due_date;
    } else {
      const loanDays = Math.max(1, parseInt(body.loan_days, 10) || defaultDays);
      due_date = addDaysIso(loan_date, loanDays);
    }

    if (due_date < loan_date) {
      return res.status(400).json({ error: 'Son teslim tarihi, ödünç tarihinden önce olamaz.' });
    }

    // Snapshot shelf_number & section_word at loan time so students know where to put it back!
    const result = db
      .prepare(
        `INSERT INTO loaned_books
          (school_number, isbn, loan_date, due_date, shelf_number, section_word, status, loaned_by, notes)
         VALUES (?, ?, ?, ?, ?, ?, 'odunc', ?, ?)`
      )
      .run(
        user.school_number,
        book.isbn,
        loan_date,
        due_date,
        book.shelf_number,
        book.section_word,
        req.account.username,
        notes
      );

    const created = db
      .prepare(
        `SELECT lb.*, u.first_name, u.last_name, u.class_name, u.user_type,
                b.book_name, b.author, b.barcode
         FROM loaned_books lb
         JOIN users u ON u.school_number = lb.school_number
         JOIN books b ON b.isbn = lb.isbn
         WHERE lb.id = ?`
      )
      .get(Number(result.lastInsertRowid));

    res.status(201).json({ loan: created });
  });

  // Return / reclaim a book — returns remembered shelf_number and section_word prominently!
  router.post('/:id/return', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const loan = db
      .prepare(
        `SELECT lb.*, u.first_name, u.last_name, u.class_name, u.user_type,
                b.book_name, b.author, b.barcode
         FROM loaned_books lb
         JOIN users u ON u.school_number = lb.school_number
         JOIN books b ON b.isbn = lb.isbn
         WHERE lb.id = ?`
      )
      .get(id);

    if (!loan) {
      return res.status(404).json({ error: 'Ödünç kaydı bulunamadı.' });
    }
    if (loan.status === 'iade_edildi') {
      return res.status(400).json({ error: 'Bu kitap zaten iade alınmış.' });
    }

    const today = todayIso();
    const wasOverdue = loan.due_date < today;
    const overdueDays = wasOverdue ? diffDays(loan.due_date, today) : 0;

    db.prepare(
      `UPDATE loaned_books
       SET status = 'iade_edildi', return_date = ?, returned_by = ?
       WHERE id = ?`
    ).run(today, req.account.username, id);

    res.json({
      loan: {
        ...loan,
        status: 'iade_edildi',
        return_date: today,
        returned_by: req.account.username,
        was_overdue: wasOverdue,
        overdue_days: overdueDays,
      },
      placement: {
        shelf_number: loan.shelf_number,
        section_word: loan.section_word,
        book_name: loan.book_name,
        isbn: loan.isbn,
      },
    });
  });

  // Extend due date
  router.post('/:id/extend', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const loan = db.prepare('SELECT * FROM loaned_books WHERE id = ?').get(id);
    if (!loan) {
      return res.status(404).json({ error: 'Ödünç kaydı bulunamadı.' });
    }
    if (loan.status !== 'odunc') {
      return res.status(400).json({ error: 'İade edilmiş kaydın süresi uzatılamaz.' });
    }

    const settings = getSettings(db);
    const days = Math.max(1, parseInt(req.body?.days, 10) || Number(settings.extension_days || 7));
    const baseDate = loan.due_date > todayIso() ? loan.due_date : todayIso();
    const newDueDate = addDaysIso(baseDate, days);

    db.prepare('UPDATE loaned_books SET due_date = ? WHERE id = ?').run(newDueDate, id);
    res.json({ ok: true, id, due_date: newDueDate, added_days: days });
  });

  return router;
}
