import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';

export const STUDENT_USERNAME = 'Nöbetçi_öğrenci';

export const DEFAULT_SETTINGS = {
  library_name: 'Anadolu Lisesi Kütüphanesi',
  student_loan_days: 14,
  teacher_loan_days: 30,
  student_max_books: 3,
  teacher_max_books: 10,
  extension_days: 7,
  student_can_add_books: false,
  google_books_api_key: '',
  categories: [
    'Roman',
    'Edebiyat',
    'Tarih',
    'Bilim',
    'Şiir',
    'Öykü',
    'Felsefe & Psikoloji',
    'Biyografi & Anı',
    'Gençlik',
    'Yabancı Dil',
    'Kaynak & Ders',
    'Sanat',
    'Din & Mitoloji',
  ],
  shelf_numbers: Array.from({ length: 20 }, (_, i) => `R-${String(i + 1).padStart(2, '0')}`),
  section_words: [
    'ROMAN',
    'TÜRK EDEBİYATI',
    'DÜNYA KLASİKLERİ',
    'TARİH',
    'BİLİM',
    'ŞİİR',
    'ÖYKÜ',
    'FELSEFE',
    'BİYOGRAFİ',
    'YABANCI DİL',
    'KAYNAK',
    'ANSİKLOPEDİ',
  ],
  classes: [
    '9-A', '9-B', '9-C', '9-D',
    '10-A', '10-B', '10-C', '10-D',
    '11-A', '11-B', '11-C', '11-D',
    '12-A', '12-B', '12-C', '12-D',
    'Öğretmen',
  ],
};

export function foldTurkish(str) {
  return String(str || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchText(...parts) {
  const joined = parts
    .filter((p) => p !== null && p !== undefined && String(p).trim() !== '')
    .map((p) => String(p).trim())
    .join(' ');
  const lower = joined.toLocaleLowerCase('tr-TR');
  const folded = foldTurkish(joined);
  return lower === folded ? lower : `${lower} ${folded}`;
}

export function normalizeQueryTerm(q) {
  return foldTurkish(q);
}

export function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days)));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const merged = structuredClone(DEFAULT_SETTINGS);
  for (const row of rows) {
    try {
      merged[row.key] = JSON.parse(row.value);
    } catch {
      merged[row.key] = row.value;
    }
  }
  return merged;
}

export function saveSettings(db, partial) {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  for (const [k, v] of Object.entries(partial)) {
    if (k in DEFAULT_SETTINGS) {
      upsert.run(k, JSON.stringify(v));
    }
  }
  return getSettings(db);
}

export function initDatabase(dbPath) {
  const resolvedPath =
    dbPath || process.env.DB_PATH || path.join(process.cwd(), 'data', 'library.db');
  const dir = path.dirname(resolvedPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');

  db.exec(`
    -- 1. Kullanıcılar Tablosu (User Table)
    CREATE TABLE IF NOT EXISTS users (
      school_number TEXT PRIMARY KEY,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'Belirtilmemiş' CHECK(gender IN ('Kız', 'Erkek', 'Belirtilmemiş')),
      class_name TEXT NOT NULL DEFAULT '',
      user_type TEXT NOT NULL DEFAULT 'Öğrenci' CHECK(user_type IN ('Öğrenci', 'Öğretmen')),
      search_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    -- 2. Kitaplar Tablosu (Book Table)
    CREATE TABLE IF NOT EXISTS books (
      isbn TEXT PRIMARY KEY,
      book_name TEXT NOT NULL,
      barcode TEXT NOT NULL DEFAULT '',
      shelf_number TEXT NOT NULL DEFAULT '',
      section_word TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '',
      publisher TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      page_number INTEGER NOT NULL DEFAULT 0 CHECK(page_number >= 0),
      quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity >= 0),
      cover_url TEXT NOT NULL DEFAULT '',
      search_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    -- 3. Ödünç Kitaplar Tablosu (Loaned Books Table)
    CREATE TABLE IF NOT EXISTS loaned_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_number TEXT NOT NULL,
      isbn TEXT NOT NULL,
      loan_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      return_date TEXT DEFAULT NULL,
      shelf_number TEXT NOT NULL DEFAULT '',
      section_word TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'odunc' CHECK(status IN ('odunc', 'iade_edildi')),
      loaned_by TEXT NOT NULL DEFAULT '',
      returned_by TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (school_number) REFERENCES users(school_number) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (isbn) REFERENCES books(isbn) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    -- Sistem Hesapları (Öğretmen hesapları + tek Nöbetçi_öğrenci hesabı)
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('teacher', 'student')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- Performans İndeksleri (4000+ kitap ve binlerce kullanıcı için)
    CREATE INDEX IF NOT EXISTS idx_books_name ON books(book_name);
    CREATE INDEX IF NOT EXISTS idx_books_barcode ON books(barcode);
    CREATE INDEX IF NOT EXISTS idx_books_author ON books(author);
    CREATE INDEX IF NOT EXISTS idx_books_shelf ON books(shelf_number);
    CREATE INDEX IF NOT EXISTS idx_books_section ON books(section_word);
    CREATE INDEX IF NOT EXISTS idx_books_category ON books(category);
    CREATE INDEX IF NOT EXISTS idx_books_search ON books(search_text);

    CREATE INDEX IF NOT EXISTS idx_users_type ON users(user_type);
    CREATE INDEX IF NOT EXISTS idx_users_class ON users(class_name);
    CREATE INDEX IF NOT EXISTS idx_users_search ON users(search_text);

    CREATE INDEX IF NOT EXISTS idx_loans_school ON loaned_books(school_number);
    CREATE INDEX IF NOT EXISTS idx_loans_isbn ON loaned_books(isbn);
    CREATE INDEX IF NOT EXISTS idx_loans_status ON loaned_books(status);
    CREATE INDEX IF NOT EXISTS idx_loans_due ON loaned_books(due_date);
    CREATE INDEX IF NOT EXISTS idx_loans_isbn_status ON loaned_books(isbn, status);
    CREATE INDEX IF NOT EXISTS idx_loans_school_status ON loaned_books(school_number, status);
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db) {
  // 1. Seed default settings if missing
  const settingCount = db.prepare('SELECT COUNT(*) AS c FROM settings').get().c;
  if (settingCount === 0) {
    saveSettings(db, DEFAULT_SETTINGS);
  }

  // 2. Seed default accounts if missing
  const teacherCount = db
    .prepare("SELECT COUNT(*) AS c FROM accounts WHERE role = 'teacher'")
    .get().c;
  if (teacherCount === 0) {
    db.prepare(
      'INSERT INTO accounts (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)'
    ).run('ogretmen', hashPassword('Ogretmen123!'), 'Kütüphane Öğretmeni', 'teacher');
  }

  const studentAccount = db
    .prepare("SELECT id FROM accounts WHERE role = 'student'")
    .get();
  if (!studentAccount) {
    db.prepare(
      'INSERT INTO accounts (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)'
    ).run(STUDENT_USERNAME, hashPassword('Kutuphane2025'), 'Nöbetçi Öğrenci', 'student');
  }

  // 3. Seed realistic Turkish high school sample records only on brand-new DB
  if (process.env.SKIP_SAMPLE_SEED === '1') return;

  const bookCount = db.prepare('SELECT COUNT(*) AS c FROM books').get().c;
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (bookCount > 0 || userCount > 0) return;

  const sampleUsers = [
    ['1001', 'Zeynep', 'Yılmaz', 'Kız', '10-A', 'Öğrenci'],
    ['1002', 'Emirhan', 'Kaya', 'Erkek', '10-A', 'Öğrenci'],
    ['1045', 'Elif', 'Demir', 'Kız', '11-B', 'Öğrenci'],
    ['1108', 'Kerem', 'Şahin', 'Erkek', '9-C', 'Öğrenci'],
    ['1214', 'Defne', 'Aydın', 'Kız', '12-A', 'Öğrenci'],
    ['1250', 'Yusuf', 'Çelik', 'Erkek', '11-A', 'Öğrenci'],
    ['OGR-01', 'Ayşe', 'Öztürk', 'Kız', 'Öğretmen', 'Öğretmen'],
    ['OGR-02', 'Mustafa', 'Arslan', 'Erkek', 'Öğretmen', 'Öğretmen'],
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (school_number, first_name, last_name, gender, class_name, user_type, search_text)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const u of sampleUsers) {
    insertUser.run(...u, buildSearchText(u[0], u[1], u[2], u[4], u[5]));
  }

  const sampleBooks = [
    ['9789753638029', 'Kürk Mantolu Madonna', '8690001000011', 'R-01', 'TÜRK EDEBİYATI', 'Roman', 'Yapı Kredi Yayınları', 'Sabahattin Ali', 160, 4],
    ['9789750718533', 'Suç ve Ceza', '8690001000028', 'R-03', 'DÜNYA KLASİKLERİ', 'Roman', 'Türkiye İş Bankası Kültür Yayınları', 'Fyodor Mihayloviç Dostoyevski', 687, 3],
    ['9789750719387', '1984', '8690001000035', 'R-04', 'DÜNYA KLASİKLERİ', 'Roman', 'Can Yayınları', 'George Orwell', 352, 5],
    ['9789750802942', 'İnce Memed 1', '8690001000042', 'R-01', 'TÜRK EDEBİYATI', 'Roman', 'Yapı Kredi Yayınları', 'Yaşar Kemal', 436, 3],
    ['9789754587173', 'Nutuk', '8690001000059', 'R-07', 'TARİH', 'Tarih', 'Türkiye İş Bankası Kültür Yayınları', 'Mustafa Kemal Atatürk', 632, 6],
    ['9789753638043', 'Kuyucaklı Yusuf', '8690001000066', 'R-01', 'TÜRK EDEBİYATI', 'Roman', 'Yapı Kredi Yayınları', 'Sabahattin Ali', 221, 2],
    ['9789750726439', 'Simyacı', '8690001000073', 'R-04', 'ROMAN', 'Roman', 'Can Yayınları', 'Paulo Coelho', 184, 4],
    ['9786053606116', 'Kozmos', '8690001000080', 'R-10', 'BİLİM', 'Bilim', 'Altın Kitaplar', 'Carl Sagan', 384, 2],
    ['9789750738609', 'Şeker Portakalı', '8690001000097', 'R-05', 'ROMAN', 'Gençlik', 'Can Yayınları', 'José Mauro de Vasconcelos', 182, 3],
    ['9789750807145', 'Saatleri Ayarlama Enstitüsü', '8690001000103', 'R-02', 'TÜRK EDEBİYATI', 'Edebiyat', 'Dergah Yayınları', 'Ahmet Hamdi Tanpınar', 382, 2],
    ['9789753424073', 'Memleketimden İnsan Manzaraları', '8690001000110', 'R-12', 'ŞİİR', 'Şiir', 'Yapı Kredi Yayınları', 'Nazım Hikmet', 540, 2],
    ['9786052950036', 'Sapiens: İnsan Türünün Kısa Bir Tarihi', '8690001000127', 'R-08', 'TARİH', 'Tarih', 'Kolektif Kitap', 'Yuval Noah Harari', 412, 3],
  ];

  const insertBook = db.prepare(`
    INSERT INTO books (isbn, book_name, barcode, shelf_number, section_word, category, publisher, author, page_number, quantity, search_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const b of sampleBooks) {
    insertBook.run(
      ...b,
      buildSearchText(b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7])
    );
  }

  // Seed 3 sample loans (2 active, 1 overdue so overdue badge is immediately visible!)
  const today = todayIso();
  const insertLoan = db.prepare(`
    INSERT INTO loaned_books (school_number, isbn, loan_date, due_date, shelf_number, section_word, status, loaned_by)
    VALUES (?, ?, ?, ?, ?, ?, 'odunc', ?)
  `);

  insertLoan.run('1001', '9789753638029', addDaysIso(today, -3), addDaysIso(today, 11), 'R-01', 'TÜRK EDEBİYATI', STUDENT_USERNAME);
  insertLoan.run('1045', '9789750719387', addDaysIso(today, -18), addDaysIso(today, -4), 'R-04', 'DÜNYA KLASİKLERİ', STUDENT_USERNAME);
  insertLoan.run('OGR-01', '9789754587173', addDaysIso(today, -5), addDaysIso(today, 25), 'R-07', 'TARİH', 'ogretmen');
}
