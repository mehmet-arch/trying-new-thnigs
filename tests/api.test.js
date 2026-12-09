import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import {
  parseDrProductHtml,
  parseIsbnSearchHtml,
  parseKitapyurduProductHtml,
  parseKitapyurduSearchHtml,
  parseTsoftProductData,
  parseTsoftProductPageHtml,
} from '../src/isbnService.js';

const tmpDb = path.join(os.tmpdir(), `kutuphane-test-${Date.now()}.db`);
process.env.SKIP_SAMPLE_SEED = '1';

const { app, db } = createApp(tmpDb);

const server = await new Promise((resolve) => {
  const s = app.listen(0, '127.0.0.1', () => resolve(s));
});

const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}`;

class Client {
  constructor() {
    this.cookie = '';
  }

  async req(method, urlPath, body = null, isFormData = false) {
    const headers = {};
    if (this.cookie) headers.Cookie = this.cookie;
    let payload;
    if (isFormData) {
      payload = body;
    } else if (body !== null) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    const res = await fetch(`${baseUrl}${urlPath}`, { method, headers, body: payload });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      this.cookie = setCookie.split(';')[0];
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json')
      ? await res.json()
      : ct.includes('spreadsheetml')
      ? Buffer.from(await res.arrayBuffer())
      : await res.text();
    return { status: res.status, data };
  }
}

async function runTests() {
  const teacher = new Client();
  const student = new Client();
  const teacher2 = new Client();

  console.log('1. Öğretmen ve Nöbetçi_öğrenci giriş & yetki testleri...');
  let r = await teacher.req('POST', '/api/auth/login', {
    username: 'ogretmen',
    password: 'Ogretmen123!',
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.account.role, 'teacher');

  // Create second individual teacher account
  r = await teacher.req('POST', '/api/auth/accounts/teacher', {
    username: 'ayse.yilmaz',
    display_name: 'Ayşe Yılmaz',
    password: 'SecretTeacher99',
  });
  assert.equal(r.status, 201);

  r = await teacher2.req('POST', '/api/auth/login', {
    username: 'ayse.yilmaz',
    password: 'SecretTeacher99',
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.account.username, 'ayse.yilmaz');

  // Login as Nöbetçi_öğrenci
  r = await student.req('POST', '/api/auth/login', {
    username: 'Nöbetçi_öğrenci',
    password: 'Kutuphane2025',
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.account.role, 'student');
  assert.equal(r.data.account.username, 'Nöbetçi_öğrenci');

  // RBAC: student cannot change settings or create users
  r = await student.req('PUT', '/api/settings', { student_loan_days: 99 });
  assert.equal(r.status, 403);
  r = await student.req('POST', '/api/users', {
    school_number: '999',
    first_name: 'Test',
    last_name: 'User',
    user_type: 'Öğrenci',
  });
  assert.equal(r.status, 403);

  console.log('2. Özelleştirme (ödünç süresi, raf, bölüm, kategori) testleri...');
  r = await teacher.req('PUT', '/api/settings', {
    library_name: 'Atatürk Anadolu Lisesi Kütüphanesi',
    student_loan_days: 10,
    categories: ['Roman', 'Tarih', 'Bilim Kurgu'],
    shelf_numbers: ['R-01', 'R-02', 'R-15'],
    section_words: ['ROMAN', 'TARİH', 'BİLİM KURGU'],
  });
  assert.equal(r.status, 200);
  assert.equal(r.data.settings.student_loan_days, 10);
  assert.ok(r.data.settings.section_words.includes('BİLİM KURGU'));

  console.log('3. Kullanıcı & Kitap tabloları ve yabancı anahtar ödünç/iade testleri...');
  r = await teacher.req('POST', '/api/users', {
    school_number: '2025',
    first_name: 'İrem',
    last_name: 'Şimşek',
    gender: 'Kız',
    class_name: '11-A',
    user_type: 'Öğrenci',
  });
  assert.equal(r.status, 201);

  r = await teacher.req('POST', '/api/books', {
    isbn: '978-975-363-802-9',
    book_name: 'Kürk Mantolu Madonna',
    barcode: '8690001000011',
    shelf_number: 'R-15',
    section_word: 'ROMAN',
    category: 'Roman',
    publisher: 'Yapı Kredi Yayınları',
    author: 'Sabahattin Ali',
    page_number: 160,
    quantity: 2,
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.book.isbn, '9789753638029');

  // Nöbetçi_öğrenci loans book by barcode!
  r = await student.req('POST', '/api/loans', {
    school_number: '2025',
    book_code: '8690001000011',
  });
  assert.equal(r.status, 201);
  const loanId = r.data.loan.id;
  assert.equal(r.data.loan.shelf_number, 'R-15');
  assert.equal(r.data.loan.section_word, 'ROMAN');

  // Verify due_date uses custom 10-day setting
  const loanDateMs = Date.parse(r.data.loan.loan_date);
  const dueDateMs = Date.parse(r.data.loan.due_date);
  assert.equal(Math.round((dueDateMs - loanDateMs) / 86400000), 10);

  // Even if the book's shelf is edited later, reclaiming remembers the shelf/section at loan time!
  r = await teacher.req('PUT', '/api/books/9789753638029', {
    shelf_number: 'R-02',
    section_word: 'TARİH',
  });
  assert.equal(r.status, 200);

  // Cannot delete book while actively loaned
  r = await teacher.req('DELETE', '/api/books/9789753638029');
  assert.equal(r.status, 400);

  // Reclaim book as Nöbetçi_öğrenci
  r = await student.req('POST', `/api/loans/${loanId}/return`);
  assert.equal(r.status, 200);
  assert.equal(r.data.placement.shelf_number, 'R-15');
  assert.equal(r.data.placement.section_word, 'ROMAN');

  console.log('4. Excel şablonu & e-Okul yapıştırma toplu aktarım testleri...');
  const tplRes = await teacher.req('GET', '/api/books/template');
  assert.equal(tplRes.status, 200);
  assert.ok(Buffer.isBuffer(tplRes.data) && tplRes.data.length > 1000);

  const fd = new FormData();
  fd.append(
    'file',
    new Blob([tplRes.data], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'kitaplar_sablon.xlsx'
  );
  r = await teacher.req('POST', '/api/books/import/preview', fd, true);
  assert.equal(r.status, 200);
  assert.equal(r.data.total, 2);

  // Paste e-Okul formatted users with combined Adı Soyadı & K/E gender
  const eOkulText = [
    'Öğrenci No\tAdı Soyadı\tCinsiyeti\tSınıfı',
    '3001\tMehmet Ali Çelik\tE\t10-B',
    '3002\tSude Nur Öztürk\tK\t10-B',
  ].join('\n');
  r = await teacher.req('POST', '/api/users/import/preview', { text: eOkulText });
  assert.equal(r.status, 200);
  assert.equal(r.data.total, 2);
  assert.equal(r.data.items[0].first_name, 'Mehmet Ali');
  assert.equal(r.data.items[0].last_name, 'Çelik');
  assert.equal(r.data.items[0].gender, 'Erkek');
  assert.equal(r.data.items[1].gender, 'Kız');

  r = await teacher.req('POST', '/api/users/import/commit', { items: r.data.items });
  assert.equal(r.status, 200);
  assert.equal(r.data.inserted, 2);

  console.log('5. 4.500 kitaplık ölçek ve Türkçe arama performans testi...');
  const bulkBooks = [];
  for (let i = 1; i <= 4500; i++) {
    const isbn = `978975${String(1000000 + i)}`;
    bulkBooks.push({
      isbn,
      book_name: i === 2345 ? 'Şeker Portakalı Özel Baskı' : `Lise Kütüphane Kitabı #${i}`,
      barcode: `869000${String(1000000 + i)}`,
      shelf_number: `R-${String((i % 20) + 1).padStart(2, '0')}`,
      section_word: i % 2 === 0 ? 'ROMAN' : 'TARİH',
      category: i % 2 === 0 ? 'Roman' : 'Tarih',
      publisher: 'Örnek Yayınevi',
      author: i === 2345 ? 'José Mauro de Vasconcelos' : `Yazar ${i}`,
      page_number: 100 + (i % 400),
      quantity: 2,
    });
  }

  const t0 = performance.now();
  r = await teacher.req('POST', '/api/books/import/commit', {
    items: bulkBooks,
    duplicate_mode: 'skip',
  });
  const importMs = Math.round(performance.now() - t0);
  assert.equal(r.status, 200);
  assert.equal(r.data.inserted, 4500);

  // Search with ASCII-folded Turkish ('seker portakali' finds 'Şeker Portakalı')
  const t1 = performance.now();
  r = await student.req('GET', '/api/books?q=seker%20portakali');
  const searchMs = Math.round(performance.now() - t1);
  assert.equal(r.status, 200);
  assert.equal(r.data.books.length, 1);
  assert.equal(r.data.books[0].book_name, 'Şeker Portakalı Özel Baskı');

  console.log(`   -> 4.500 kitap ekleme: ${importMs} ms | Türkçe arama: ${searchMs} ms`);

  console.log('6. JSON Yedekleme & Geri Yükleme testi...');
  const backupRes = await teacher.req('GET', '/api/settings/backup');
  assert.equal(backupRes.status, 200);
  assert.ok(backupRes.data.books.length >= 4500);

  console.log('7. ISBNSearch.org & Kitapyurdu HTML ayrıştırıcı testleri...');
  const sampleIsbnSearchHtml = `
    <html><head><title>K&#252;rk Mantolu Madonna | ISBN Search</title></head>
    <body>
      <div class="thumbnail"><img src="https://images.isbnsearch.org/9789753638029.jpg" /></div>
      <div class="bookinfo">
        <h1>K&uuml;rk Mantolu Madonna</h1>
        <p><strong>ISBN-13:</strong> 9789753638029</p>
        <p><strong>Author:</strong> Sabahattin Ali</p>
        <p><strong>Publisher:</strong> Yap&#305; Kredi Yay&#305;nlar&#305;</p>
        <p><strong>Pages:</strong> 160 pages</p>
      </div>
    </body></html>
  `;
  const parsedIsbnSearch = parseIsbnSearchHtml(sampleIsbnSearchHtml, '9789753638029');
  assert.ok(parsedIsbnSearch);
  assert.equal(parsedIsbnSearch.source, 'ISBNSearch.org');
  assert.equal(parsedIsbnSearch.book_name, 'Kürk Mantolu Madonna');
  assert.equal(parsedIsbnSearch.author, 'Sabahattin Ali');
  assert.equal(parsedIsbnSearch.publisher, 'Yapı Kredi Yayınları');
  assert.equal(parsedIsbnSearch.page_number, 160);

  // Bot challenge page must be cleanly skipped
  assert.equal(parseIsbnSearchHtml('<html><body>Verify you are human cf-browser-verification</body></html>', '9789753638029'), null);

  const sampleKySearch = `<div class="product-cr"><a href="https://www.kitapyurdu.com/kitap/kurk-mantolu-madonna/12064.html">Kürk Mantolu Madonna</a></div>`;
  assert.equal(
    parseKitapyurduSearchHtml(sampleKySearch),
    'https://www.kitapyurdu.com/kitap/kurk-mantolu-madonna/12064.html'
  );

  const sampleKyProduct = `
    <html><head>
      <script type="application/ld+json">
        {"@type":"Book","name":"İnce Memed 1","author":{"name":"Yaşar Kemal"},"publisher":{"name":"Yapı Kredi Yayınları"},"numberOfPages":"436"}
      </script>
    </head><body>
      <div>İlgili Kategoriler: Kitap Edebiyat Roman (Yerli)</div>
    </body></html>
  `;
  const parsedKy = parseKitapyurduProductHtml(sampleKyProduct, '9789750802942');
  assert.ok(parsedKy);
  assert.equal(parsedKy.source, 'Kitapyurdu');
  assert.equal(parsedKy.book_name, 'İnce Memed 1');
  assert.equal(parsedKy.author, 'Yaşar Kemal');
  assert.equal(parsedKy.publisher, 'Yapı Kredi Yayınları');
  assert.equal(parsedKy.page_number, 436);
  assert.equal(parsedKy.category, 'Roman');

  // BKM Kitap (T-Soft) PRODUCT_DATA & product page test with real ISBN 9786059520775 (Noragami 4. Cilt)
  const sampleBkmSearch = `
    <script>
      PRODUCT_DATA.push(JSON.parse('{"code":"9786059520775","name":"Noragami 4. Cilt","brand":"Gerekli \\u015eeyler Yay\\u0131nc\\u0131l\\u0131k","model":"Ada\\u00e7itoka","category":"\\u00c7izgi Roman Kitaplar\\u0131","url":"noragami-4"}'));
    </script>
  `;
  const tsoftList = parseTsoftProductData(sampleBkmSearch);
  assert.equal(tsoftList.length, 1);
  assert.equal(tsoftList[0].code, '9786059520775');
  assert.equal(tsoftList[0].url, 'noragami-4');

  const sampleBkmProduct = `
    <html><body>
      <h1 id="productName">Noragami 4. Cilt</h1>
      <div id="productBrandText">Gerekli Şeyler Yayıncılık</div>
      <div id="productModelText">Adaçitoka</div>
      <div>Türü : Çizgi Roman Kitapları</div>
      <div>Sayfa Sayısı : 196</div>
      <div>ISBN : 9786059520775</div>
    </body></html>
  `;
  const parsedBkm = parseTsoftProductPageHtml(sampleBkmProduct, '9786059520775', 'BKM Kitap', tsoftList[0]);
  assert.ok(parsedBkm);
  assert.equal(parsedBkm.source, 'BKM Kitap');
  assert.equal(parsedBkm.book_name, 'Noragami 4. Cilt');
  assert.equal(parsedBkm.author, 'Adaçitoka');
  assert.equal(parsedBkm.publisher, 'Gerekli Şeyler Yayıncılık');
  assert.equal(parsedBkm.page_number, 196);
  assert.equal(parsedBkm.category, 'Gençlik');

  const sampleDrHtml = `
    <html><head>
      <script type="application/ld+json">
        {"@type":"Product","name":"1984","gtin13":"9789750719387","brand":{"name":"Can Yayınları"},"author":{"name":"George Orwell"}}
      </script>
    </head><body><div>Sayfa Sayısı: 352</div></body></html>
  `;
  const parsedDr = parseDrProductHtml(sampleDrHtml, '9789750719387');
  assert.ok(parsedDr);
  assert.equal(parsedDr.source, 'D&R');
  assert.equal(parsedDr.book_name, '1984');
  assert.equal(parsedDr.publisher, 'Can Yayınları');
  assert.equal(parsedDr.page_number, 352);

  console.log('TÜM TESTLER BAŞARIYLA GEÇTİ!');
}

try {
  await runTests();
} finally {
  server.close();
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    if (fs.existsSync(tmpDb + suffix)) fs.unlinkSync(tmpDb + suffix);
  }
}
