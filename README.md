# Lise Kütüphane Yönetim Sistemi

1.000+ kitaplık lise kütüphaneleri için geliştirilmiş, nöbetçi öğrencilerin kolayca kullanabileceği, yüksek düzeyde özelleştirilebilir, **%100 ücretsiz ve açık kaynak Türkçe** kütüphane yönetim uygulaması.

## Öne Çıkan Özellikler

- **Kolay Windows Kurulumu (`.exe`) ve Otomatik Güncelleme**:
  - Tek tıkla Türkçe kurulum sihirbazı (`Lise-Kutuphane-Kurulum-X.Y.Z.exe`) — yönetici şifresi veya Node.js kurulumu gerektirmez, masaüstü kısayolu oluşturur.
  - **Ücretsiz Otomatik Güncelleme (GitHub Releases)**: Yeni bir hata düzeltmesi veya özellik yayınlandığında uygulama açılışta yeni sürümü otomatik algılar; öğretmen tek tıkla indirip kurabilir.
  - **Veri Güvenliği**: SQLite veritabanı uygulama klasöründen ayrı olarak Windows'ta `AppData\Roaming\Lise Kütüphane Yönetim Sistemi\library.db` içinde saklanır; güncellemeler mevcut kitap, kullanıcı ve ödünç kayıtlarını kesinlikle silmez.
- **Rol Bazlı Güvenlik (Öğretmen & Nöbetçi Öğrenci)**:
  - **Öğretmen / Yönetici Hesapları**: Her öğretmen kendi kullanıcı adı ve şifresiyle giriş yapar. Katalog yönetimi, toplu aktarım, ayarlar/özelleştirme, hesap yönetimi, yedekleme ve güncellemelere tam erişim sağlar.
  - **Tek Nöbetçi Öğrenci Hesabı (`Nöbetçi_öğrenci`)**: Tüm nöbetçi öğrencilerin ortak kullandığı tek hesap. Ödünç verme, iade alma ve kitap/kullanıcı arama yapabilir; silme ve sistem ayarlarına erişemez.
- **3 Temel İlişkisel Veritabanı Tablosu (SQLite + Foreign Key)**:
  - **Kullanıcılar (`users`)**: Ad, Soyad, Okul Numarası (PK), Cinsiyet, Sınıf, Kullanıcı Türü (`Öğrenci` / `Öğretmen`).
  - **Kitaplar (`books`)**: Kitap Adı, ISBN Numarası (PK), Barkod, Raf Numarası, Bölüm Kelimesi, Kategori, Yayınevi, Yazar, Sayfa Sayısı, Adet.
  - **Ödünç Kitaplar (`loaned_books`)**: `school_number` (FK) ve `isbn` (FK) yabancı anahtarları, ödünç tarihi, son teslim tarihi, iade tarihi ve **ödünç anında kaydedilen Raf Numarası & Bölüm Kelimesi**.
- **İade Anında Rafa Yerleştirme Hatırlatıcısı**:
  - Bir kitap iade alındığında, ödünç verildiği anda kaydedilmiş olan **Bölüm Kelimesi** ve **Raf Numarası** ekranda büyük ve belirgin bir kartta gösterilir.
- **ISBN ile Otomatik Kitap Bilgisi Doldurma (7 Ücretsiz Kaynak)**:
  - **BKM Kitap**, **Kitapsepeti**, **Pandora**, **D&R**, **ISBNSearch.org**, **Google Books** ve **Open Library** üzerinden kitap adı, yazar, yayınevi, sayfa sayısı ve kategori bilgilerini paralel sorgulayıp otomatik birleştirir.
- **Çoklu Veri Ekleme Yöntemleri**:
  - Manuel form (+ ISBN otomatik doldurma)
  - Excel (`.xlsx`) ve CSV dosya yükleme (hazır Türkçe şablonlar ve **MEB e-Okul** sütun tanıma desteği)
  - Excel / Google E-Tablolar'dan doğrudan kopyala-yapıştır
  - Hızlı Barkod / Toplu ISBN Tarama
  - Excel dışa aktarma ve tam JSON yedekleme / geri yükleme

## Okullar İçin Kurulum (`.exe`)

1. GitHub deposundaki **Releases** bölümünden en son `Lise-Kutuphane-Kurulum-X.Y.Z.exe` dosyasını indirin.
2. Çift tıklayıp Türkçe kurulum sihirbazıyla kurun (Yönetici izni gerektirmez).
3. Masaüstündeki **Lise Kütüphane** kısayolundan açın.

## Yeni Güncelleme Nasıl Yayınlanır? (Geliştiriciler İçin)

> **Önemli:** Ücretsiz GitHub Actions derlemesi ve şifresiz otomatik `.exe` güncellemesi için GitHub deposunun **Public (Herkese Açık)** olması gerekir.

Hata düzeltmesi veya yeni özellik eklediğinizde tüm okullara otomatik güncelleme göndermek için yalnızca 2 komut yeterlidir:

```bash
npm version patch   # Hata düzeltmesi (1.0.0 -> 1.0.1) veya: npm version minor (1.0.0 -> 1.1.0)
git push --follow-tags
```

Etiket (`v1.0.1`) pushlandığında `.github/workflows/release-windows.yml` otomatik olarak çalışır:
1. Testleri (`npm test`) çalıştırır,
2. Windows `.exe` kurulum dosyasını ve `latest.yml` güncelleme manifestini derler,
3. **GitHub Releases**'ta yayınlar.

Okullardaki kurulu uygulamalar bir sonraki açılışta yeni sürümü otomatik algılar ve tek tıkla güncellenir.

### Yerel Bilgisayarda Geliştirme ve Manuel `.exe` Derleme

Node.js 22+ gerektirir:

```bash
npm install
npm start          # Tarayıcıda geliştirme (http://localhost:3000)
npm run desktop    # Masaüstü Electron penceresinde çalıştırma
npm run build:win  # Yerel Windows .exe kurulum dosyası üretme (dist/ klasörüne)
npm test           # Otomatik testleri çalıştırma
```

## Varsayılan Giriş Bilgileri

İlk kurulumda aşağıdaki hesaplar otomatik oluşturulur (**Ayarlar > Hesaplar & Güvenlik** bölümünden şifreleri değiştirmeniz önerilir):

| Hesap Türü | Kullanıcı Adı | Varsayılan Şifre |
| --- | --- | --- |
| Öğretmen / Yönetici | `ogretmen` | `Ogretmen123!` |
| Nöbetçi Öğrenci | `Nöbetçi_öğrenci` | `Kutuphane2025` |
