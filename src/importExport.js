import ExcelJS from 'exceljs';
import { foldTurkish } from './db.js';
import { normalizeIsbn } from './isbnService.js';

const BOOK_HEADER_ALIASES = {
  isbn: ['isbn', 'isbn no', 'isbn numarasi', 'isbn number', 'isbn13', 'isbn10'],
  book_name: ['kitap adi', 'kitap', 'eser adi', 'eser', 'book name', 'bookname', 'title', 'ad', 'adi'],
  barcode: ['barkod', 'barkod no', 'barcode', 'demirbas', 'demirbas no'],
  shelf_number: ['raf', 'raf no', 'raf numarasi', 'shelf', 'shelf number', 'shelf no'],
  section_word: ['bolum', 'bolum kelimesi', 'kisim', 'kisim kelimesi', 'section', 'section word', 'yer'],
  category: ['kategori', 'tur', 'turu', 'konu', 'category'],
  publisher: ['yayinevi', 'yayin evi', 'yayin', 'publisher'],
  author: ['yazar', 'yazar adi', 'yazari', 'author'],
  page_number: ['sayfa', 'sayfa sayisi', 'page', 'page number', 'pages'],
  quantity: ['adet', 'stok', 'sayi', 'miktar', 'nusha', 'quantity', 'qty', 'count'],
};

const USER_HEADER_ALIASES = {
  school_number: ['okul no', 'okul numarasi', 'ogrenci no', 'ogrenci numarasi', 'sicil no', 'no', 'numara', 'school number', 'schoolnumber', 'id'],
  first_name: ['ad', 'adi', 'isim', 'ismi', 'first name', 'firstname', 'name'],
  last_name: ['soyad', 'soyadi', 'soyisim', 'last name', 'lastname', 'surname'],
  full_name: ['ad soyad', 'adi soyadi', 'isim soyisim', 'full name', 'fullname'],
  gender: ['cinsiyet', 'cinsiyeti', 'gender', 'sex'],
  class_name: ['sinif', 'sinifi', 'sube', 'sinif sube', 'sinif/sube', 'class', 'class name', 'grade'],
  user_type: ['kullanici turu', 'tur', 'turu', 'tip', 'tipi', 'rol', 'unvan', 'user type', 'usertype', 'type'],
};

function matchHeader(headerText, aliasesMap) {
  const norm = foldTurkish(String(headerText || '').replace(/[_-]/g, ' '));
  if (!norm) return null;
  for (const [field, aliases] of Object.entries(aliasesMap)) {
    if (aliases.includes(norm)) return field;
  }
  // Partial match fallback
  for (const [field, aliases] of Object.entries(aliasesMap)) {
    for (const a of aliases) {
      if (a.length >= 4 && norm.includes(a)) return field;
    }
  }
  return null;
}

export function normalizeGender(val) {
  const f = foldTurkish(val);
  if (!f) return 'Belirtilmemiş';
  if (f === 'k' || f.startsWith('kiz') || f.startsWith('kadin') || f === 'f' || f === 'female' || f === 'bayan') {
    return 'Kız';
  }
  if (f === 'e' || f.startsWith('erkek') || f === 'm' || f === 'male' || f === 'bay') {
    return 'Erkek';
  }
  return 'Belirtilmemiş';
}

export function normalizeUserType(val, className = '') {
  const f = foldTurkish(val);
  if (f.includes('ogretmen') || f.includes('teacher') || f.includes('personel') || f.includes('idare')) {
    return 'Öğretmen';
  }
  if (!f && foldTurkish(className).includes('ogretmen')) {
    return 'Öğretmen';
  }
  return 'Öğrenci';
}

function splitFullName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first_name: '', last_name: '' };
  if (parts.length === 1) return { first_name: parts[0], last_name: '-' };
  return {
    first_name: parts.slice(0, -1).join(' '),
    last_name: parts[parts.length - 1],
  };
}

function cellToString(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (val.text !== undefined) return String(val.text).trim();
    if (Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('').trim();
    }
    if (val.result !== undefined) return String(val.result).trim();
  }
  return String(val).trim();
}

export function parseDelimitedText(text) {
  const cleaned = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];

  // Detect delimiter from first line: tab > semicolon > comma
  const firstLine = lines[0];
  let delimiter = ',';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  if (tabCount >= semiCount && tabCount >= commaCount && tabCount > 0) delimiter = '\t';
  else if (semiCount >= commaCount && semiCount > 0) delimiter = ';';

  const rows = [];
  for (const line of lines) {
    const cells = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          current += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delimiter) {
          cells.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
    }
    cells.push(current.trim());
    rows.push(cells);
  }
  return rows;
}

export async function extractRowsFromUpload(buffer, originalFilename) {
  const ext = String(originalFilename || '').toLowerCase();
  if (ext.endsWith('.csv') || ext.endsWith('.tsv') || ext.endsWith('.txt')) {
    return parseDelimitedText(buffer.toString('utf8'));
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const rows = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const arr = [];
    const maxCol = row.cellCount;
    for (let c = 1; c <= maxCol; c++) {
      arr.push(cellToString(row.getCell(c).value));
    }
    if (arr.some((v) => v !== '')) {
      rows.push(arr);
    }
  });
  return rows;
}

export function mapBookRows(rawRows, defaults = {}) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { items: [], errors: ['Veri bulunamadı.'], detectedColumns: {} };
  }

  // Check whether first row is a header row
  const firstRow = rawRows[0];
  const colMap = {};
  let matchedCount = 0;
  firstRow.forEach((cell, idx) => {
    const field = matchHeader(cell, BOOK_HEADER_ALIASES);
    if (field && colMap[field] === undefined) {
      colMap[field] = idx;
      matchedCount++;
    }
  });

  let startIdx = 1;
  if (matchedCount < 2) {
    // Assume standard column order without header:
    // ISBN, Kitap Adı, Barkod, Raf No, Bölüm, Kategori, Yayınevi, Yazar, Sayfa, Adet
    startIdx = 0;
    colMap.isbn = 0;
    colMap.book_name = 1;
    colMap.barcode = 2;
    colMap.shelf_number = 3;
    colMap.section_word = 4;
    colMap.category = 5;
    colMap.publisher = 6;
    colMap.author = 7;
    colMap.page_number = 8;
    colMap.quantity = 9;
  }

  const items = [];
  const errors = [];

  for (let i = startIdx; i < rawRows.length; i++) {
    const r = rawRows[i];
    const rowNum = i + 1;
    const get = (field) => (colMap[field] !== undefined ? String(r[colMap[field]] || '').trim() : '');

    const rawIsbn = get('isbn');
    const isbn = normalizeIsbn(rawIsbn) || rawIsbn;
    const book_name = get('book_name');

    if (!isbn && !book_name) continue;
    if (!isbn) {
      errors.push(`Satır ${rowNum}: ISBN numarası eksik ("${book_name}").`);
      continue;
    }
    if (!book_name) {
      errors.push(`Satır ${rowNum}: Kitap adı eksik (ISBN: ${isbn}).`);
      continue;
    }

    const pageParsed = parseInt(get('page_number'), 10);
    const qtyParsed = parseInt(get('quantity'), 10);

    items.push({
      isbn,
      book_name,
      barcode: get('barcode') || isbn,
      shelf_number: get('shelf_number') || defaults.shelf_number || 'R-01',
      section_word: get('section_word') || defaults.section_word || 'ROMAN',
      category: get('category') || defaults.category || 'Roman',
      publisher: get('publisher'),
      author: get('author'),
      page_number: Number.isFinite(pageParsed) && pageParsed >= 0 ? pageParsed : 0,
      quantity: Number.isFinite(qtyParsed) && qtyParsed >= 1 ? qtyParsed : 1,
    });
  }

  return { items, errors, detectedColumns: colMap };
}

export function mapUserRows(rawRows, defaults = {}) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) {
    return { items: [], errors: ['Veri bulunamadı.'], detectedColumns: {} };
  }

  // Scan first 5 rows in case e-Okul exports have title rows above the header
  let headerRowIndex = 0;
  let colMap = {};
  let bestMatches = 0;

  for (let rIdx = 0; rIdx < Math.min(5, rawRows.length); rIdx++) {
    const candidateMap = {};
    let count = 0;
    rawRows[rIdx].forEach((cell, idx) => {
      const field = matchHeader(cell, USER_HEADER_ALIASES);
      if (field && candidateMap[field] === undefined) {
        candidateMap[field] = idx;
        count++;
      }
    });
    if (count > bestMatches) {
      bestMatches = count;
      colMap = candidateMap;
      headerRowIndex = rIdx;
    }
  }

  let startIdx = headerRowIndex + 1;
  if (bestMatches < 2) {
    // Assume standard column order without header:
    // Okul No, Ad, Soyad, Cinsiyet, Sınıf, Kullanıcı Türü
    startIdx = 0;
    colMap = {
      school_number: 0,
      first_name: 1,
      last_name: 2,
      gender: 3,
      class_name: 4,
      user_type: 5,
    };
  }

  const items = [];
  const errors = [];

  for (let i = startIdx; i < rawRows.length; i++) {
    const r = rawRows[i];
    const rowNum = i + 1;
    const get = (field) => (colMap[field] !== undefined ? String(r[colMap[field]] || '').trim() : '');

    const school_number = get('school_number');
    let first_name = get('first_name');
    let last_name = get('last_name');

    if ((!first_name || !last_name) && colMap.full_name !== undefined) {
      const split = splitFullName(get('full_name'));
      first_name = first_name || split.first_name;
      last_name = last_name || split.last_name;
    } else if (first_name && !last_name && first_name.includes(' ')) {
      const split = splitFullName(first_name);
      first_name = split.first_name;
      last_name = split.last_name;
    }

    if (!school_number && !first_name && !last_name) continue;
    if (!school_number) {
      errors.push(`Satır ${rowNum}: Okul numarası eksik ("${first_name} ${last_name}").`);
      continue;
    }
    if (!first_name) {
      errors.push(`Satır ${rowNum}: Ad eksik (Okul No: ${school_number}).`);
      continue;
    }

    const class_name = get('class_name') || defaults.class_name || '';
    const user_type = normalizeUserType(get('user_type') || defaults.user_type, class_name);

    items.push({
      school_number,
      first_name,
      last_name: last_name || '-',
      gender: normalizeGender(get('gender')),
      class_name: class_name || (user_type === 'Öğretmen' ? 'Öğretmen' : ''),
      user_type,
    });
  }

  return { items, errors, detectedColumns: colMap };
}

function styleHeaderRow(sheet) {
  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1F5A43' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

export async function generateBooksTemplateBuffer() {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Kitaplar');
  sheet.columns = [
    { header: 'ISBN', key: 'isbn', width: 18 },
    { header: 'Kitap Adı', key: 'book_name', width: 32 },
    { header: 'Barkod', key: 'barcode', width: 18 },
    { header: 'Raf Numarası', key: 'shelf_number', width: 14 },
    { header: 'Bölüm Kelimesi', key: 'section_word', width: 20 },
    { header: 'Kategori', key: 'category', width: 18 },
    { header: 'Yayınevi', key: 'publisher', width: 26 },
    { header: 'Yazar', key: 'author', width: 24 },
    { header: 'Sayfa Sayısı', key: 'page_number', width: 14 },
    { header: 'Adet', key: 'quantity', width: 10 },
  ];
  styleHeaderRow(sheet);
  sheet.addRow({
    isbn: '9789753638029',
    book_name: 'Kürk Mantolu Madonna',
    barcode: '8690001000011',
    shelf_number: 'R-01',
    section_word: 'TÜRK EDEBİYATI',
    category: 'Roman',
    publisher: 'Yapı Kredi Yayınları',
    author: 'Sabahattin Ali',
    page_number: 160,
    quantity: 3,
  });
  sheet.addRow({
    isbn: '9789750719387',
    book_name: '1984',
    barcode: '8690001000035',
    shelf_number: 'R-04',
    section_word: 'DÜNYA KLASİKLERİ',
    category: 'Roman',
    publisher: 'Can Yayınları',
    author: 'George Orwell',
    page_number: 352,
    quantity: 5,
  });
  return wb.xlsx.writeBuffer();
}

export async function generateUsersTemplateBuffer() {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Kullanıcılar');
  sheet.columns = [
    { header: 'Okul Numarası', key: 'school_number', width: 16 },
    { header: 'Ad', key: 'first_name', width: 20 },
    { header: 'Soyad', key: 'last_name', width: 20 },
    { header: 'Cinsiyet', key: 'gender', width: 14 },
    { header: 'Sınıf', key: 'class_name', width: 14 },
    { header: 'Kullanıcı Türü', key: 'user_type', width: 16 },
  ];
  styleHeaderRow(sheet);
  sheet.addRow({
    school_number: '1453',
    first_name: 'Ahmet',
    last_name: 'Yılmaz',
    gender: 'Erkek',
    class_name: '10-A',
    user_type: 'Öğrenci',
  });
  sheet.addRow({
    school_number: '1454',
    first_name: 'Selin',
    last_name: 'Kaya',
    gender: 'Kız',
    class_name: '11-B',
    user_type: 'Öğrenci',
  });
  sheet.addRow({
    school_number: 'OGR-10',
    first_name: 'Fatma',
    last_name: 'Demir',
    gender: 'Kız',
    class_name: 'Öğretmen',
    user_type: 'Öğretmen',
  });
  return wb.xlsx.writeBuffer();
}

export async function exportBooksToXlsxBuffer(books) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Kitaplar');
  sheet.columns = [
    { header: 'ISBN', key: 'isbn', width: 18 },
    { header: 'Kitap Adı', key: 'book_name', width: 34 },
    { header: 'Barkod', key: 'barcode', width: 18 },
    { header: 'Raf Numarası', key: 'shelf_number', width: 14 },
    { header: 'Bölüm Kelimesi', key: 'section_word', width: 20 },
    { header: 'Kategori', key: 'category', width: 18 },
    { header: 'Yayınevi', key: 'publisher', width: 26 },
    { header: 'Yazar', key: 'author', width: 24 },
    { header: 'Sayfa Sayısı', key: 'page_number', width: 14 },
    { header: 'Toplam Adet', key: 'quantity', width: 13 },
    { header: 'Müsait Adet', key: 'available_quantity', width: 13 },
  ];
  styleHeaderRow(sheet);
  for (const b of books) {
    sheet.addRow(b);
  }
  return wb.xlsx.writeBuffer();
}

export async function exportUsersToXlsxBuffer(users) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Kullanıcılar');
  sheet.columns = [
    { header: 'Okul Numarası', key: 'school_number', width: 16 },
    { header: 'Ad', key: 'first_name', width: 20 },
    { header: 'Soyad', key: 'last_name', width: 20 },
    { header: 'Cinsiyet', key: 'gender', width: 14 },
    { header: 'Sınıf', key: 'class_name', width: 14 },
    { header: 'Kullanıcı Türü', key: 'user_type', width: 16 },
    { header: 'Aktif Ödünç', key: 'active_loans', width: 14 },
  ];
  styleHeaderRow(sheet);
  for (const u of users) {
    sheet.addRow(u);
  }
  return wb.xlsx.writeBuffer();
}

export async function exportLoansToXlsxBuffer(loans) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Ödünç Kayıtları');
  sheet.columns = [
    { header: 'Kayıt No', key: 'id', width: 10 },
    { header: 'Okul Numarası', key: 'school_number', width: 15 },
    { header: 'Kullanıcı', key: 'user_full_name', width: 24 },
    { header: 'Sınıf', key: 'class_name', width: 12 },
    { header: 'ISBN', key: 'isbn', width: 18 },
    { header: 'Kitap Adı', key: 'book_name', width: 32 },
    { header: 'Raf Numarası', key: 'shelf_number', width: 14 },
    { header: 'Bölüm Kelimesi', key: 'section_word', width: 20 },
    { header: 'Ödünç Tarihi', key: 'loan_date', width: 14 },
    { header: 'Son Teslim Tarihi', key: 'due_date', width: 16 },
    { header: 'İade Tarihi', key: 'return_date', width: 14 },
    { header: 'Durum', key: 'status_label', width: 16 },
  ];
  styleHeaderRow(sheet);
  for (const l of loans) {
    sheet.addRow({
      ...l,
      user_full_name: `${l.first_name || ''} ${l.last_name || ''}`.trim(),
      status_label: l.status === 'iade_edildi' ? 'İade Edildi' : l.is_overdue ? 'Gecikmiş' : 'Ödünçte',
    });
  }
  return wb.xlsx.writeBuffer();
}
