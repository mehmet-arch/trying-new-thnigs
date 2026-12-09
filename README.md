# Lise Kütüphane Yönetim Sistemi

4.000+ kitaplık lise kütüphaneleri için geliştirilmiş, nöbetçi öğrencilerin kolayca kullanabileceği, yüksek düzeyde özelleştirilebilir, **Türkçe** kütüphane yönetim uygulaması.

## Öne Çıkan Özellikler

- **Rol Bazlı Güvenlik (Öğretmen & Nöbetçi Öğrenci)**:
  - **Öğretmen / Yönetici Hesapları**: Her öğretmen kendi kullanıcı adı ve şifresiyle giriş yapar. Katalog yönetimi, toplu aktarım, ayarlar/özelleştirme, hesap yönetimi ve yedeklemeye tam erişim sağlar.
  - **Tek Nöbetçi Öğrenci Hesabı (`Nöbetçi_öğrenci`)**: Tüm nöbetçi öğrencilerin ortak kullandığı tek hesap. Ödünç verme, iade alma ve kitap/kullanıcı arama yapabilir; silme ve sistem ayarlarına erişemez.
- **3 Temel İlişkisel Veritabanı Tablosu (SQLite + Foreign Key)**:
  - **Kullanıcılar (`users`)**: Ad, Soyad, Okul Numarası (PK), Cinsiyet, Sınıf, Kullanıcı Türü (`Öğrenci` / `Öğretmen`).
  - **Kitaplar (`books`)**: Kitap Adı, ISBN Numarası (PK), Barkod, Raf Numarası, Bölüm Kelimesi, Kategori, Yayınevi, Yazar, Sayfa Sayısı, Adet.
  - **Ödünç Kitaplar (`loaned_books`)**: `school_number` (FK) ve `isbn` (FK) yabancı anahtarları, ödünç tarihi, son teslim tarihi, iade tarihi ve **ödünç anında kaydedilen Raf Numarası & Bölüm Kelimesi**.
- **İade Anında Rafa Yerleştirme Hatırlatıcısı**:
  - Bir kitap iade alındığında, ödünç verildiği anda kaydedilmiş olan **Bölüm Kelimesi** ve **Raf Numarası** ekranda büyük ve belirgin bir kartta gösterilir; böylece nöbetçi öğrenci kitabı hangi rafa koyacağını hemen görür.
- **ISBN ile Otomatik Kitap Bilgisi Doldurma (4 Kaynaklı)**:
  - Tekli kitap eklerken veya **Hızlı Barkod / Toplu ISBN Tarama** modunda ISBN numarasını girerek/okutarak **Kitapyurdu**, **ISBNSearch.org**, **Google Books** ve **Open Library** üzerinden kitap adı, yazar, yayınevi, sayfa sayısı ve kategori bilgilerini otomatik birleştirip doldurur. Türkçe ISBN'lerde (`978-975`, `978-605`, `978-625`) önce Kitapyurdu verilerini tercih eder.
- **Çoklu Veri Ekleme Yöntemleri**:
  - Manuel form (+ ISBN otomatik doldurma)
  - Excel (`.xlsx`) ve CSV dosya yükleme (hazır Türkçe şablonlar ve **MEB e-Okul** sütun tanıma desteği)
  - Excel / Google E-Tablolar'dan doğrudan kopyala-yapıştır
  - Hızlı Barkod / Toplu ISBN Tarama
  - Excel dışa aktarma ve tam JSON yedekleme / geri yükleme
- **Yüksek Özelleştirilebilirlik**:
  - Öğrenci/öğretmen ödünç süreleri, maksimum kitap sınırları, süre uzatma günleri, kategoriler, raf numaraları (toplu raf üretici dahil), bölüm kelimeleri ve sınıflar Ayarlar ekranından anında düzenlenebilir.

## Kurulum ve Çalıştırma

Node.js 22+ gerektirir (yerleşik SQLite kullanır, ek veritabanı kurulumu gerekmez).

```bash
npm install
npm start
```

Uygulama varsayılan olarak `http://localhost:3000` adresinde açılır (`PORT` ortam değişkeniyle değiştirilebilir).

## Varsayılan Giriş Bilgileri

İlk kurulumda aşağıdaki hesaplar otomatik oluşturulur (giriş yaptıktan sonra **Ayarlar > Hesaplar & Güvenlik** bölümünden şifreleri değiştirmeniz önerilir):

| Hesap Türü | Kullanıcı Adı | Varsayılan Şifre |
| --- | --- | --- |
| Öğretmen / Yönetici | `ogretmen` | `Ogretmen123!` |
| Nöbetçi Öğrenci | `Nöbetçi_öğrenci` | `Kutuphane2025` |

## Testleri Çalıştırma

```bash
npm test
```
