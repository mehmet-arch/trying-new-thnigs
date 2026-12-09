import express from 'express';
import multer from 'multer';
import { buildSearchText, getSettings, normalizeQueryTerm } from '../db.js';
import {
  exportBooksToXlsxBuffer,
  extractRowsFromUpload,
  generateBooksTemplateBuffer,
  mapBookRows,
  parseDelimitedText,
} from '../importExport.js';
import { lookupIsbnMetadata, normalizeIsbn } from '../isbnService.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function canManageBooks(db, account) {
  if (account.role === 'teacher') return true;
  const settings = getSettings(db);
  return Boolean(settings.student_can_add_books);
}

export function createBooksRoutes(db, { requireAuth, requireTeacher }) {
  const router = express.Router();

  const requireBookWrite = (req, res, next) => {
    if (!canManageBooks(db, req.account)) {
      return res.status(403).json({
        error: 'Kitap ekleme veya düzenleme yetkiniz yok. Öğretmen hesabıyla giriş yapın veya Ayarlardan izin verin.',
      });
    }
    next();
  };

  // Download Excel template
  router.get('/template', requireAuth, async (req, res) => {
    try {
      const buf = await generateBooksTemplateBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="kitaplar_sablon.xlsx"');
      res.send(Buffer.from(buf));
    } catch (err) {
      res.status(500).json({ error: 'Şablon oluşturulamadı: ' + err.message });
    }
  });

  // Export books to Excel
  router.get('/export', requireAuth, async (req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT b.*,
            COALESCE(l.active_loans, 0) AS active_loans,
            MAX(0, b.quantity - COALESCE(l.active_loans, 0)) AS available_quantity
           FROM books b
           LEFT JOIN (
             SELECT isbn, COUNT(*) AS active_loans
             FROM loaned_books
             WHERE status = 'odunc'
             GROUP BY isbn
           ) l ON l.isbn = b.isbn
           ORDER BY b.book_name ASC`
        )
        .all();
      const buf = await exportBooksToXlsxBuffer(rows);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="kutuphane_kitaplar.xlsx"');
      res.send(Buffer.from(buf));
    } catch (err) {
      res.status(500).json({ error: 'Dışa aktarma başarısız: ' + err.message });
    }
  });

  // Fetch metadata from Kitapyurdu, ISBNSearch.org, Google Books, and Open Library
  router.get('/isbn-fetch/:isbn', requireAuth, async (req, res) => {
    const settings = getSettings(db);
    const result = await lookupIsbnMetadata(req.params.isbn, {
      googleApiKey: settings.google_books_api_key,
    });
    const existing = result.isbn
      ? db.prepare('SELECT isbn, book_name, quantity FROM books WHERE isbn = ?').get(result.isbn)
      : null;
    res.json({ ...result, existing_book: existing || null });
  });

  // Batch ISBN lookup for rapid barcode scanning
  router.post('/isbn-batch-fetch', requireAuth, requireBookWrite, async (req, res) => {
    const rawList = Array.isArray(req.body?.isbns) ? req.body.isbns : [];
    const uniqueIsbns = [...new Set(rawList.map((x) => normalizeIsbn(x)).filter(Boolean))].slice(0, 50);

    if (uniqueIsbns.length === 0) {
      return res.status(400).json({ error: 'En az bir geçerli ISBN giriniz.' });
    }

    const settings = getSettings(db);
    const results = [];
    // Process in chunks of 5 to be polite to APIs while staying fast
    for (let i = 0; i < uniqueIsbns.length; i += 5) {
      const chunk = uniqueIsbns.slice(i, i + 5);
      const chunkRes = await Promise.all(
        chunk.map(async (isbn) => {
          const meta = await lookupIsbnMetadata(isbn, {
            googleApiKey: settings.google_books_api_key,
          });
          const existing = db
            .prepare('SELECT isbn, book_name, quantity FROM books WHERE isbn = ?')
            .get(isbn);
          return { ...meta, existing_book: existing || null };
        })
      );
      results.push(...chunkRes);
    }

    res.json({ results });
  });

  // Quick lookup by ISBN or barcode for Loan/Return Desk
  router.get('/lookup/:code', requireAuth, (req, res) => {
    const raw = String(req.params.code || '').trim();
    const cleaned = normalizeIsbn(raw);
    const row = db
      .prepare(
        `SELECT b.*,
          COALESCE(l.active_loans, 0) AS active_loans,
          MAX(0, b.quantity - COALESCE(l.active_loans, 0)) AS available_quantity
         FROM books b
         LEFT JOIN (
           SELECT isbn, COUNT(*) AS active_loans
           FROM loaned_books
           WHERE status = 'odunc'
           GROUP BY isbn
         ) l ON l.isbn = b.isbn
         WHERE b.isbn = ? OR b.isbn = ? OR b.barcode = ? OR b.barcode = ?
         LIMIT 1`
      )
      .get(raw, cleaned, raw, cleaned);

    if (!row) {
      return res.status(404).json({ error: 'Bu ISBN veya barkod ile kayıtlı kitap bulunamadı.' });
    }
    res.json({ book: row });
  });

  // Paginated, searchable, filterable book list (optimized for 4,000+ books)
  router.get('/', requireAuth, (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 30));
    const offset = (page - 1) * limit;

    const q = normalizeQueryTerm(req.query.q || '');
    const category = String(req.query.category || '').trim();
    const section_word = String(req.query.section_word || '').trim();
    const shelf_number = String(req.query.shelf_number || '').trim();
    const availability = String(req.query.availability || 'all').trim();

    const sortMap = {
      book_name: 'b.book_name',
      author: 'b.author',
      shelf_number: 'b.shelf_number',
      section_word: 'b.section_word',
      quantity: 'b.quantity',
      page_number: 'b.page_number',
      created_at: 'b.created_at',
    };
    const sortCol = sortMap[req.query.sort] || 'b.book_name';
    const sortDir = req.query.dir === 'desc' ? 'DESC' : 'ASC';

    const where = [];
    const params = [];

    if (q) {
      const tokens = q.split(' ').filter(Boolean);
      for (const tok of tokens) {
        where.push('b.search_text LIKE ?');
        params.push(`%${tok}%`);
      }
    }
    if (category) {
      where.push('b.category = ?');
      params.push(category);
    }
    if (section_word) {
      where.push('b.section_word = ?');
      params.push(section_word);
    }
    if (shelf_number) {
      where.push('b.shelf_number = ?');
      params.push(shelf_number);
    }
    if (availability === 'available') {
      where.push('(b.quantity - COALESCE(l.active_loans, 0)) > 0');
    } else if (availability === 'loaned') {
      where.push('COALESCE(l.active_loans, 0) > 0');
    } else if (availability === 'out') {
      where.push('(b.quantity - COALESCE(l.active_loans, 0)) <= 0');
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const loanJoin = `
      LEFT JOIN (
        SELECT isbn, COUNT(*) AS active_loans
        FROM loaned_books
        WHERE status = 'odunc'
        GROUP BY isbn
      ) l ON l.isbn = b.isbn
    `;

    const total = db
      .prepare(`SELECT COUNT(*) AS c FROM books b ${loanJoin} ${whereSql}`)
      .get(...params).c;

    const books = db
      .prepare(
        `SELECT b.isbn, b.book_name, b.barcode, b.shelf_number, b.section_word,
                b.category, b.publisher, b.author, b.page_number, b.quantity, b.cover_url, b.created_at,
                COALESCE(l.active_loans, 0) AS active_loans,
                MAX(0, b.quantity - COALESCE(l.active_loans, 0)) AS available_quantity
         FROM books b
         ${loanJoin}
         ${whereSql}
         ORDER BY ${sortCol} ${sortDir}, b.isbn ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({
      books,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  });

  // Create single book
  router.post('/', requireAuth, requireBookWrite, (req, res) => {
    const b = req.body || {};
    const isbn = normalizeIsbn(b.isbn) || String(b.isbn || '').trim();
    const book_name = String(b.book_name || '').trim();
    const barcode = String(b.barcode || '').trim() || isbn;
    const shelf_number = String(b.shelf_number || '').trim();
    const section_word = String(b.section_word || '').trim();
    const category = String(b.category || '').trim();
    const publisher = String(b.publisher || '').trim();
    const author = String(b.author || '').trim();
    const page_number = Math.max(0, parseInt(b.page_number, 10) || 0);
    const quantity = Math.max(1, parseInt(b.quantity, 10) || 1);
    const cover_url = String(b.cover_url || '').trim();

    if (!isbn) {
      return res.status(400).json({ error: 'ISBN numarası zorunludur.' });
    }
    if (!book_name) {
      return res.status(400).json({ error: 'Kitap adı zorunludur.' });
    }
    if (!shelf_number || !section_word) {
      return res.status(400).json({ error: 'Raf numarası ve bölüm kelimesi zorunludur.' });
    }

    const exists = db.prepare('SELECT isbn FROM books WHERE isbn = ?').get(isbn);
    if (exists) {
      return res.status(409).json({
        error: 'Bu ISBN numarasına sahip bir kitap zaten kayıtlı. Düzenleyebilir veya adedini artırabilirsiniz.',
      });
    }

    const search_text = buildSearchText(
      isbn, book_name, barcode, shelf_number, section_word, category, publisher, author
    );

    db.prepare(
      `INSERT INTO books (isbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, search_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      isbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, search_text
    );

    const created = db.prepare('SELECT * FROM books WHERE isbn = ?').get(isbn);
    res.status(201).json({ book: { ...created, active_loans: 0, available_quantity: created.quantity } });
  });

  // Update book
  router.put('/:isbn', requireAuth, requireBookWrite, (req, res) => {
    const oldIsbn = req.params.isbn;
    const existing = db.prepare('SELECT * FROM books WHERE isbn = ?').get(oldIsbn);
    if (!existing) {
      return res.status(404).json({ error: 'Kitap bulunamadı.' });
    }

    const b = req.body || {};
    const newIsbn = b.isbn !== undefined ? (normalizeIsbn(b.isbn) || String(b.isbn).trim()) : oldIsbn;
    const book_name = b.book_name !== undefined ? String(b.book_name).trim() : existing.book_name;
    const barcode = b.barcode !== undefined ? String(b.barcode).trim() : existing.barcode;
    const shelf_number = b.shelf_number !== undefined ? String(b.shelf_number).trim() : existing.shelf_number;
    const section_word = b.section_word !== undefined ? String(b.section_word).trim() : existing.section_word;
    const category = b.category !== undefined ? String(b.category).trim() : existing.category;
    const publisher = b.publisher !== undefined ? String(b.publisher).trim() : existing.publisher;
    const author = b.author !== undefined ? String(b.author).trim() : existing.author;
    const page_number = b.page_number !== undefined ? Math.max(0, parseInt(b.page_number, 10) || 0) : existing.page_number;
    const quantity = b.quantity !== undefined ? Math.max(0, parseInt(b.quantity, 10) || 0) : existing.quantity;
    const cover_url = b.cover_url !== undefined ? String(b.cover_url).trim() : existing.cover_url;

    if (!newIsbn || !book_name) {
      return res.status(400).json({ error: 'ISBN ve kitap adı boş olamaz.' });
    }

    const activeLoans = db
      .prepare("SELECT COUNT(*) AS c FROM loaned_books WHERE isbn = ? AND status = 'odunc'")
      .get(oldIsbn).c;
    if (quantity < activeLoans) {
      return res.status(400).json({
        error: `Bu kitaptan şu anda ${activeLoans} adet ödünç verilmiş. Toplam adet ${activeLoans} değerinden az olamaz.`,
      });
    }

    if (newIsbn !== oldIsbn) {
      const clash = db.prepare('SELECT isbn FROM books WHERE isbn = ?').get(newIsbn);
      if (clash) {
        return res.status(409).json({ error: 'Yeni ISBN başka bir kitapta kayıtlı.' });
      }
    }

    const search_text = buildSearchText(
      newIsbn, book_name, barcode, shelf_number, section_word, category, publisher, author
    );

    db.prepare(
      `UPDATE books
       SET isbn = ?, book_name = ?, barcode = ?, shelf_number = ?, section_word = ?,
           category = ?, publisher = ?, author = ?, page_number = ?, quantity = ?, cover_url = ?, search_text = ?
       WHERE isbn = ?`
    ).run(
      newIsbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, search_text, oldIsbn
    );

    const updated = db.prepare('SELECT * FROM books WHERE isbn = ?').get(newIsbn);
    res.json({
      book: {
        ...updated,
        active_loans: activeLoans,
        available_quantity: Math.max(0, updated.quantity - activeLoans),
      },
    });
  });

  // Delete book (Teacher only)
  router.delete('/:isbn', requireTeacher, (req, res) => {
    const isbn = req.params.isbn;
    const existing = db.prepare('SELECT isbn, book_name FROM books WHERE isbn = ?').get(isbn);
    if (!existing) {
      return res.status(404).json({ error: 'Kitap bulunamadı.' });
    }

    const activeLoans = db
      .prepare("SELECT COUNT(*) AS c FROM loaned_books WHERE isbn = ? AND status = 'odunc'")
      .get(isbn).c;
    if (activeLoans > 0) {
      return res.status(400).json({
        error: `Bu kitap şu anda ${activeLoans} kullanıcıda ödünçte olduğu için silinemez. Önce iade alın.`,
      });
    }

    const forceHistory = req.query.force === '1';
    const historyCount = db
      .prepare('SELECT COUNT(*) AS c FROM loaned_books WHERE isbn = ?')
      .get(isbn).c;

    if (historyCount > 0 && !forceHistory) {
      return res.status(409).json({
        error: `Bu kitabın ${historyCount} adet geçmiş ödünç kaydı var. Geçmiş kayıtlarla birlikte silmek için onaylayın.`,
        has_history: true,
        history_count: historyCount,
      });
    }

    db.exec('BEGIN');
    try {
      if (historyCount > 0) {
        db.prepare('DELETE FROM loaned_books WHERE isbn = ?').run(isbn);
      }
      db.prepare('DELETE FROM books WHERE isbn = ?').run(isbn);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Kitap silinirken hata oluştu: ' + err.message });
    }

    res.json({ ok: true });
  });

  // Preview Excel / CSV / Pasted text import
  router.post(
    '/import/preview',
    requireAuth,
    requireBookWrite,
    upload.single('file'),
    async (req, res) => {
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
          shelf_number: req.body?.default_shelf_number || 'R-01',
          section_word: req.body?.default_section_word || 'ROMAN',
          category: req.body?.default_category || 'Roman',
        };

        const { items, errors, detectedColumns } = mapBookRows(rawRows, defaults);

        // Annotate which ISBNs already exist
        const checkStmt = db.prepare('SELECT isbn, quantity FROM books WHERE isbn = ?');
        let existingCount = 0;
        const preview = items.map((item) => {
          const found = checkStmt.get(item.isbn);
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
    }
  );

  // Commit bulk import (fast SQLite transaction, handles 4,000+ books effortlessly!)
  router.post('/import/commit', requireAuth, requireBookWrite, (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const duplicateMode = req.body?.duplicate_mode || 'skip'; // 'skip' | 'update' | 'increment'

    if (items.length === 0) {
      return res.status(400).json({ error: 'İçe aktarılacak kitap bulunamadı.' });
    }

    const checkStmt = db.prepare('SELECT isbn, quantity FROM books WHERE isbn = ?');
    const insertStmt = db.prepare(`
      INSERT INTO books (isbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, search_text)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE books
      SET book_name = ?, barcode = ?, shelf_number = ?, section_word = ?, category = ?,
          publisher = ?, author = ?, page_number = ?, quantity = ?, cover_url = ?, search_text = ?
      WHERE isbn = ?
    `);
    const incStmt = db.prepare('UPDATE books SET quantity = quantity + ? WHERE isbn = ?');

    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];

    db.exec('BEGIN');
    try {
      for (let i = 0; i < items.length; i++) {
        const b = items[i] || {};
        const isbn = normalizeIsbn(b.isbn) || String(b.isbn || '').trim();
        const book_name = String(b.book_name || '').trim();
        if (!isbn || !book_name) {
          errors.push(`Kayıt #${i + 1}: ISBN veya kitap adı eksik.`);
          continue;
        }
        const barcode = String(b.barcode || '').trim() || isbn;
        const shelf_number = String(b.shelf_number || 'R-01').trim();
        const section_word = String(b.section_word || 'ROMAN').trim();
        const category = String(b.category || '').trim();
        const publisher = String(b.publisher || '').trim();
        const author = String(b.author || '').trim();
        const page_number = Math.max(0, parseInt(b.page_number, 10) || 0);
        const quantity = Math.max(1, parseInt(b.quantity, 10) || 1);
        const cover_url = String(b.cover_url || '').trim();
        const search_text = buildSearchText(
          isbn, book_name, barcode, shelf_number, section_word, category, publisher, author
        );

        const existing = checkStmt.get(isbn);
        if (!existing) {
          insertStmt.run(
            isbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, search_text
          );
          inserted++;
        } else if (duplicateMode === 'update') {
          updateStmt.run(
            book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, cover_url, search_text, isbn
          );
          updated++;
        } else if (duplicateMode === 'increment') {
          incStmt.run(quantity, isbn);
          updated++;
        } else {
          skipped++;
        }
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Toplu kayıt sırasında hata: ' + err.message });
    }

    res.json({ inserted, updated, skipped, errors });
  });

  return router;
}
