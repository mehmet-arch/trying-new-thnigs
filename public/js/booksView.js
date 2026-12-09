import { apiRequest, triggerDownload } from './api.js';
import {
  buildOptionsHtml,
  closeModal,
  debounce,
  esc,
  formatNumberTr,
  ICONS,
  openModal,
  showToast,
} from './utils.js';

export function renderBooksView(container, ctx) {
  const canWrite = ctx.account.role === 'teacher' || Boolean(ctx.settings.student_can_add_books);
  const isTeacher = ctx.account.role === 'teacher';

  const state = {
    page: 1,
    limit: 30,
    q: '',
    category: '',
    section_word: '',
    shelf_number: '',
    availability: 'all',
    sort: 'book_name',
    dir: 'asc',
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Kitaplar Kataloğu</h1>
        <p>Tüm kütüphane kitaplarını arayın, filtreleyin, ISBN ile otomatik ekleyin veya Excel'den aktarın.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="btn-export-books">
          ${ICONS.download}
          <span>Excel Dışa Aktar</span>
        </button>
        ${
          canWrite
            ? `
            <button type="button" class="btn btn-secondary" id="btn-bulk-books">
              ${ICONS.upload}
              <span>Toplu Ekle (Excel / ISBN / Yapıştır)</span>
            </button>
            <button type="button" class="btn btn-primary" id="btn-add-book">
              ${ICONS.plus}
              <span>Yeni Kitap Ekle</span>
            </button>
          `
            : ''
        }
      </div>
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ICONS.search}
        <input type="text" id="books-search" placeholder="Kitap adı, yazar, yayınevi, ISBN, barkod veya raf ara..." />
      </div>
      <select id="books-filter-section" class="filter-select" aria-label="Bölüm filtresi">
        ${buildOptionsHtml(ctx.settings.section_words, '', true, 'Tüm Bölümler')}
      </select>
      <select id="books-filter-shelf" class="filter-select" aria-label="Raf filtresi">
        ${buildOptionsHtml(ctx.settings.shelf_numbers, '', true, 'Tüm Raflar')}
      </select>
      <select id="books-filter-category" class="filter-select" aria-label="Kategori filtresi">
        ${buildOptionsHtml(ctx.settings.categories, '', true, 'Tüm Kategoriler')}
      </select>
      <select id="books-filter-avail" class="filter-select" aria-label="Durum filtresi">
        <option value="all">Tüm Durumlar</option>
        <option value="available">Müsait Olanlar</option>
        <option value="loaned">Ödünçte Olanlar</option>
        <option value="out">Tümü Ödünçte (0 Müsait)</option>
      </select>
    </div>

    <div id="books-table-area">
      <div class="empty-state"><div class="spinner"></div></div>
    </div>
  `;

  const searchInput = document.getElementById('books-search');
  const sectionSel = document.getElementById('books-filter-section');
  const shelfSel = document.getElementById('books-filter-shelf');
  const categorySel = document.getElementById('books-filter-category');
  const availSel = document.getElementById('books-filter-avail');
  const tableArea = document.getElementById('books-table-area');

  document.getElementById('btn-export-books')?.addEventListener('click', () => {
    triggerDownload('/api/books/export');
  });
  document.getElementById('btn-add-book')?.addEventListener('click', () => openBookModal(null));
  document.getElementById('btn-bulk-books')?.addEventListener('click', () => openBulkImportModal());

  const reload = async () => {
    const params = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
      q: state.q,
      category: state.category,
      section_word: state.section_word,
      shelf_number: state.shelf_number,
      availability: state.availability,
      sort: state.sort,
      dir: state.dir,
    });
    try {
      const data = await apiRequest(`/api/books?${params.toString()}`);
      renderTable(data);
    } catch (err) {
      tableArea.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
    }
  };

  const debouncedSearch = debounce((val) => {
    state.q = val;
    state.page = 1;
    reload();
  }, 200);

  searchInput.addEventListener('input', (e) => debouncedSearch(e.target.value));
  sectionSel.addEventListener('change', (e) => {
    state.section_word = e.target.value;
    state.page = 1;
    reload();
  });
  shelfSel.addEventListener('change', (e) => {
    state.shelf_number = e.target.value;
    state.page = 1;
    reload();
  });
  categorySel.addEventListener('change', (e) => {
    state.category = e.target.value;
    state.page = 1;
    reload();
  });
  availSel.addEventListener('change', (e) => {
    state.availability = e.target.value;
    state.page = 1;
    reload();
  });

  function renderTable({ books, pagination }) {
    if (!books.length) {
      tableArea.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <h3>Kitap bulunamadı</h3>
            <p>Arama kriterlerinizi değiştirin veya yeni kitap ekleyin.</p>
          </div>
        </div>
      `;
      return;
    }

    tableArea.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Kitap / Yazar</th>
              <th>ISBN / Barkod</th>
              <th>Bölüm / Raf</th>
              <th>Kategori / Yayınevi</th>
              <th>Sayfa</th>
              <th>Stok (Müsait)</th>
              ${canWrite ? '<th style="text-align:right;">İşlem</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${books
              .map(
                (b) => `
                <tr>
                  <td>
                    <div class="book-title-cell">${esc(b.book_name)}</div>
                    <div class="book-sub-cell">${esc(b.author || 'Yazar belirtilmemiş')}</div>
                  </td>
                  <td>
                    <div class="mono">${esc(b.isbn)}</div>
                    ${b.barcode && b.barcode !== b.isbn ? `<div class="book-sub-cell mono">Barkod: ${esc(b.barcode)}</div>` : ''}
                  </td>
                  <td>
                    <span class="shelf-tag">${esc(b.section_word || '—')} <span class="shelf-sep">/</span> ${esc(b.shelf_number || '—')}</span>
                  </td>
                  <td>
                    <div>${b.category ? `<span class="badge badge-neutral">${esc(b.category)}</span>` : '—'}</div>
                    <div class="book-sub-cell">${esc(b.publisher || '')}</div>
                  </td>
                  <td class="mono">${b.page_number ? formatNumberTr(b.page_number) : '—'}</td>
                  <td>
                    <span class="badge ${b.available_quantity > 0 ? 'badge-success' : 'badge-danger'}">
                      ${b.available_quantity} / ${b.quantity}
                    </span>
                    ${b.active_loans > 0 ? `<div class="book-sub-cell">${b.active_loans} ödünçte</div>` : ''}
                  </td>
                  ${
                    canWrite
                      ? `
                      <td>
                        <div class="table-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-edit-isbn="${esc(b.isbn)}">Düzenle</button>
                          ${
                            isTeacher
                              ? `<button type="button" class="btn btn-ghost btn-sm text-danger" data-del-isbn="${esc(b.isbn)}" data-del-name="${esc(b.book_name)}">Sil</button>`
                              : ''
                          }
                        </div>
                      </td>
                    `
                      : ''
                  }
                </tr>
              `
              )
              .join('')}
          </tbody>
        </table>
      </div>
      <div class="pagination-bar">
        <div>Toplam <strong>${formatNumberTr(pagination.total)}</strong> kitap • Sayfa ${pagination.page} / ${pagination.totalPages}</div>
        <div class="pagination-controls">
          <select id="books-limit-sel" class="filter-select" style="min-width:95px; padding:5px 8px;">
            <option value="30" ${state.limit === 30 ? 'selected' : ''}>30 / sayfa</option>
            <option value="60" ${state.limit === 60 ? 'selected' : ''}>60 / sayfa</option>
            <option value="100" ${state.limit === 100 ? 'selected' : ''}>100 / sayfa</option>
          </select>
          <button type="button" class="btn btn-secondary btn-sm" id="books-prev" ${pagination.page <= 1 ? 'disabled' : ''}>Önceki</button>
          <button type="button" class="btn btn-secondary btn-sm" id="books-next" ${pagination.page >= pagination.totalPages ? 'disabled' : ''}>Sonraki</button>
        </div>
      </div>
    `;

    document.getElementById('books-limit-sel')?.addEventListener('change', (e) => {
      state.limit = parseInt(e.target.value, 10) || 30;
      state.page = 1;
      reload();
    });
    document.getElementById('books-prev')?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        reload();
      }
    });
    document.getElementById('books-next')?.addEventListener('click', () => {
      if (state.page < pagination.totalPages) {
        state.page++;
        reload();
      }
    });

    tableArea.querySelectorAll('[data-edit-isbn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = books.find((b) => b.isbn === btn.dataset.editIsbn);
        if (found) openBookModal(found);
      });
    });

    tableArea.querySelectorAll('[data-del-isbn]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const isbn = btn.dataset.delIsbn;
        const name = btn.dataset.delName;
        if (!confirm(`"${name}" (${isbn}) kitabını silmek istediğinize emin misiniz?`)) return;
        try {
          await apiRequest(`/api/books/${encodeURIComponent(isbn)}`, { method: 'DELETE' });
          showToast('Kitap silindi.');
          reload();
        } catch (err) {
          if (err.data?.has_history) {
            if (confirm(`${err.message}\n\nGeçmiş ödünç kayıtlarıyla birlikte silinsin mi?`)) {
              try {
                await apiRequest(`/api/books/${encodeURIComponent(isbn)}?force=1`, { method: 'DELETE' });
                showToast('Kitap ve geçmiş kayıtları silindi.');
                reload();
              } catch (e2) {
                showToast(e2.message, 'error');
              }
            }
          } else {
            showToast(err.message, 'error', 4500);
          }
        }
      });
    });
  }

  // Manual Add / Edit Modal with ISBN Auto-Fill
  function openBookModal(book) {
    const isEdit = Boolean(book);
    const shelves = ctx.settings.shelf_numbers || [];
    const sections = ctx.settings.section_words || [];
    const categories = ctx.settings.categories || [];

    openModal({
      title: isEdit ? 'Kitabı Düzenle' : 'Yeni Kitap Ekle',
      bodyHtml: `
        ${
          !isEdit
            ? `
            <div class="isbn-fetch-banner">
              <div style="font-weight:700; font-size:13.5px; color:var(--accent); margin-bottom:6px;">
                ISBN ile Otomatik Bilgi Doldur
              </div>
              <div class="input-row">
                <input type="text" id="book-isbn-lookup" class="form-control mono"
                  placeholder="ISBN okutun veya yazın (Örn: 9789753638029)..." />
                <button type="button" class="btn btn-primary" id="btn-isbn-fetch">
                  ${ICONS.spark}
                  <span>Bilgileri Getir</span>
                </button>
              </div>
              <div id="isbn-fetch-status" class="form-help" style="margin-top:6px;">
                BKM Kitap, Kitapsepeti, Pandora, D&amp;R, ISBNSearch.org, Google Books ve Open Library üzerinden bilgileri otomatik doldurur.
              </div>
            </div>
          `
            : ''
        }

        <form id="book-form" class="form-grid">
          <div class="form-group">
            <label class="form-label" for="bf-isbn">ISBN Numarası <span class="req">*</span></label>
            <input type="text" id="bf-isbn" class="form-control mono" required value="${esc(book?.isbn || '')}" placeholder="978..." />
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-barcode">Barkod</label>
            <input type="text" id="bf-barcode" class="form-control mono" value="${esc(book?.barcode || '')}" placeholder="Boş bırakılırsa ISBN kullanılır" />
          </div>
          <div class="form-group full">
            <label class="form-label" for="bf-name">Kitap Adı <span class="req">*</span></label>
            <input type="text" id="bf-name" class="form-control" required value="${esc(book?.book_name || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-author">Yazar</label>
            <input type="text" id="bf-author" class="form-control" value="${esc(book?.author || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-publisher">Yayınevi</label>
            <input type="text" id="bf-publisher" class="form-control" value="${esc(book?.publisher || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-section">Bölüm Kelimesi <span class="req">*</span></label>
            <select id="bf-section" class="form-control" required>
              ${buildOptionsHtml(sections, book?.section_word || sections[0] || '', false)}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-shelf">Raf Numarası <span class="req">*</span></label>
            <select id="bf-shelf" class="form-control" required>
              ${buildOptionsHtml(shelves, book?.shelf_number || shelves[0] || '', false)}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-category">Kategori</label>
            <select id="bf-category" class="form-control">
              ${buildOptionsHtml(categories, book?.category || '', true, 'Seçiniz...')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-pages">Sayfa Sayısı</label>
            <input type="number" id="bf-pages" class="form-control" min="0" value="${esc(book?.page_number ?? 0)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="bf-qty">Adet (Stok) <span class="req">*</span></label>
            <input type="number" id="bf-qty" class="form-control" min="1" required value="${esc(book?.quantity ?? 1)}" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="bf-cancel">İptal</button>
        <button type="submit" form="book-form" class="btn btn-primary" id="bf-save">
          ${isEdit ? 'Değişiklikleri Kaydet' : 'Kitabı Kaydet'}
        </button>
      `,
      onMount: () => {
        document.getElementById('bf-cancel')?.addEventListener('click', closeModal);

        const lookupInput = document.getElementById('book-isbn-lookup');
        const fetchBtn = document.getElementById('btn-isbn-fetch');
        const statusEl = document.getElementById('isbn-fetch-status');

        const doIsbnFetch = async () => {
          const val = (lookupInput?.value || document.getElementById('bf-isbn').value).trim();
          if (!val) {
            showToast('Lütfen bir ISBN numarası girin.', 'warning');
            return;
          }
          fetchBtn.disabled = true;
          statusEl.innerHTML = `<span class="spinner spinner-sm"></span> BKM Kitap, Kitapsepeti, Pandora, D&amp;R, ISBNSearch.org, Google Books ve Open Library sorgulanıyor...`;
          try {
            const res = await apiRequest(`/api/books/isbn-fetch/${encodeURIComponent(val)}`);
            document.getElementById('bf-isbn').value = res.isbn || val;
            if (!document.getElementById('bf-barcode').value) {
              document.getElementById('bf-barcode').value = res.isbn || val;
            }
            if (res.found && res.book) {
              if (res.book.book_name) document.getElementById('bf-name').value = res.book.book_name;
              if (res.book.author) document.getElementById('bf-author').value = res.book.author;
              if (res.book.publisher) document.getElementById('bf-publisher').value = res.book.publisher;
              if (res.book.page_number) document.getElementById('bf-pages').value = res.book.page_number;
              if (res.book.category) {
                const catSel = document.getElementById('bf-category');
                if ([...catSel.options].some((o) => o.value === res.book.category)) {
                  catSel.value = res.book.category;
                }
              }
              statusEl.innerHTML = `<span class="text-success"><strong>Bilgiler dolduruldu!</strong> Kaynak: ${esc(res.sources.join(' + '))}.</span>`;
              if (res.existing_book) {
                statusEl.innerHTML += ` <span class="text-danger">Uyarı: Bu ISBN zaten kayıtlı ("${esc(res.existing_book.book_name)}").</span>`;
              }
            } else {
              const links = res.external_links
                ? ` <a href="${esc(res.external_links.bkmkitap)}" target="_blank" rel="noopener">BKM Kitap'ta Bak</a> • <a href="${esc(res.external_links.kitapsepeti)}" target="_blank" rel="noopener">Kitapsepeti'nde Bak</a> • <a href="${esc(res.external_links.isbnsearch)}" target="_blank" rel="noopener">ISBNSearch.org'da Bak</a>`
                : '';
              const diag = Array.isArray(res.diagnostics)
                ? `<div style="font-size:11.5px; color:var(--ink-muted); margin-top:4px;">Kaynak durumu: ${esc(res.diagnostics.map((d) => `${d.source}: ${d.status}`).join(' | '))}</div>`
                : '';
              statusEl.innerHTML = `<span class="text-danger">${esc(res.error || 'Bilgi bulunamadı.')}</span>${links}${diag}`;
            }
          } catch (err) {
            statusEl.innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
          } finally {
            fetchBtn.disabled = false;
          }
        };

        fetchBtn?.addEventListener('click', doIsbnFetch);
        lookupInput?.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            doIsbnFetch();
          }
        });

        document.getElementById('book-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const saveBtn = document.getElementById('bf-save');
          saveBtn.disabled = true;
          const payload = {
            isbn: document.getElementById('bf-isbn').value.trim(),
            barcode: document.getElementById('bf-barcode').value.trim(),
            book_name: document.getElementById('bf-name').value.trim(),
            author: document.getElementById('bf-author').value.trim(),
            publisher: document.getElementById('bf-publisher').value.trim(),
            section_word: document.getElementById('bf-section').value,
            shelf_number: document.getElementById('bf-shelf').value,
            category: document.getElementById('bf-category').value,
            page_number: parseInt(document.getElementById('bf-pages').value, 10) || 0,
            quantity: parseInt(document.getElementById('bf-qty').value, 10) || 1,
          };

          try {
            if (isEdit) {
              await apiRequest(`/api/books/${encodeURIComponent(book.isbn)}`, {
                method: 'PUT',
                body: payload,
              });
              showToast('Kitap bilgileri güncellendi.');
            } else {
              await apiRequest('/api/books', { method: 'POST', body: payload });
              showToast('Yeni kitap kataloğa eklendi.');
            }
            closeModal();
            reload();
          } catch (err) {
            showToast(err.message, 'error', 4500);
            saveBtn.disabled = false;
          }
        });
      },
    });
  }

  // Multi-method Bulk Import Modal (Excel/CSV, Batch ISBN Scanner, Clipboard Paste)
  function openBulkImportModal() {
    let activeTab = 'excel';
    let previewItems = [];

    const shelves = ctx.settings.shelf_numbers || ['R-01'];
    const sections = ctx.settings.section_words || ['ROMAN'];
    const categories = ctx.settings.categories || ['Roman'];

    openModal({
      title: 'Toplu Kitap Ekleme (Excel / CSV / Hızlı ISBN / Yapıştır)',
      large: true,
      bodyHtml: `
        <div class="tabs-bar" id="book-import-tabs">
          <button type="button" class="tab-btn active" data-tab="excel">1. Excel / CSV Dosyası</button>
          <button type="button" class="tab-btn" data-tab="isbn">2. Hızlı Barkod / Toplu ISBN Tarama</button>
          <button type="button" class="tab-btn" data-tab="paste">3. Excel'den Kopyala-Yapıştır</button>
        </div>

        <div class="form-grid-3" style="margin-bottom:16px;">
          <div class="form-group">
            <label class="form-label">Varsayılan Bölüm</label>
            <select id="bi-def-section" class="form-control">${buildOptionsHtml(sections, sections[0])}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Varsayılan Raf</label>
            <select id="bi-def-shelf" class="form-control">${buildOptionsHtml(shelves, shelves[0])}</select>
          </div>
          <div class="form-group">
            <label class="form-label">Varsayılan Kategori</label>
            <select id="bi-def-category" class="form-control">${buildOptionsHtml(categories, categories[0])}</select>
          </div>
        </div>

        <!-- TAB 1: EXCEL / CSV -->
        <div id="bi-pane-excel">
          <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:12px;">
            <span class="text-secondary" style="font-size:13.5px;">Türkçe sütun başlıkları otomatik tanınır (.xlsx veya .csv).</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-dl-book-tpl">
              ${ICONS.download}
              <span>Örnek Excel Şablonu İndir</span>
            </button>
          </div>
          <label class="dropzone" id="bi-dropzone" style="display:block;">
            <input type="file" id="bi-file-input" accept=".xlsx,.csv,.tsv,.txt" style="display:none;" />
            <div style="font-weight:700; margin-bottom:4px;">Excel (.xlsx) veya CSV dosyası seçin ya da buraya sürükleyin</div>
            <div class="text-muted" style="font-size:13px;">4.000+ kitap tek seferde birkaç saniyede aktarılır.</div>
          </label>
        </div>

        <!-- TAB 2: BATCH ISBN SCANNER -->
        <div id="bi-pane-isbn" style="display:none;">
          <div class="alert-box alert-info">
            USB barkod okuyucuyla kitapların ISBN barkodlarını alt alta okutun (her satıra bir ISBN) ve <strong>"ISBN Bilgilerini Getir"</strong> butonuna tıklayın. Sistem tüm kitapların adını, yazarını, yayınevini ve sayfa sayısını otomatik getirir!
          </div>
          <div class="form-group">
            <label class="form-label" for="bi-isbn-list">ISBN Listesi (Her satıra 1 ISBN, en fazla 50)</label>
            <textarea id="bi-isbn-list" class="form-control mono" rows="5" placeholder="9789753638029&#10;9789750719387&#10;9789754587173"></textarea>
          </div>
          <div style="margin-top:10px;">
            <button type="button" class="btn btn-primary" id="btn-batch-isbn-fetch">
              ${ICONS.spark}
              <span>ISBN Bilgilerini Otomatik Getir</span>
            </button>
          </div>
        </div>

        <!-- TAB 3: PASTE -->
        <div id="bi-pane-paste" style="display:none;">
          <div class="form-group">
            <label class="form-label" for="bi-paste-text">Excel veya Google E-Tablolar'dan kopyaladığınız satırları yapıştırın</label>
            <textarea id="bi-paste-text" class="form-control mono" rows="6"
              placeholder="ISBN&#9;Kitap Adı&#9;Barkod&#9;Raf No&#9;Bölüm&#9;Kategori&#9;Yayınevi&#9;Yazar&#9;Sayfa&#9;Adet"></textarea>
          </div>
          <div style="margin-top:10px;">
            <button type="button" class="btn btn-primary" id="btn-parse-book-paste">Önizleme Oluştur</button>
          </div>
        </div>

        <div id="bi-preview-area" style="margin-top:18px;"></div>
      `,
      footerHtml: `
        <select id="bi-dup-mode" class="filter-select" style="margin-right:auto; min-width:220px;">
          <option value="skip">Mevcut ISBN varsa: Atla</option>
          <option value="increment">Mevcut ISBN varsa: Adedini Artır</option>
          <option value="update">Mevcut ISBN varsa: Bilgileri Güncelle</option>
        </select>
        <button type="button" class="btn btn-secondary" id="bi-cancel">Kapat</button>
        <button type="button" class="btn btn-primary" id="bi-commit" disabled>İçe Aktarmayı Tamamla</button>
      `,
      onMount: () => {
        const previewArea = document.getElementById('bi-preview-area');
        const commitBtn = document.getElementById('bi-commit');
        document.getElementById('bi-cancel')?.addEventListener('click', closeModal);
        document.getElementById('btn-dl-book-tpl')?.addEventListener('click', () => {
          triggerDownload('/api/books/template');
        });

        const switchTab = (tab) => {
          activeTab = tab;
          document.querySelectorAll('#book-import-tabs .tab-btn').forEach((b) => {
            b.classList.toggle('active', b.dataset.tab === tab);
          });
          document.getElementById('bi-pane-excel').style.display = tab === 'excel' ? '' : 'none';
          document.getElementById('bi-pane-isbn').style.display = tab === 'isbn' ? '' : 'none';
          document.getElementById('bi-pane-paste').style.display = tab === 'paste' ? '' : 'none';
        };

        document.querySelectorAll('#book-import-tabs .tab-btn').forEach((b) => {
          b.addEventListener('click', () => switchTab(b.dataset.tab));
        });

        function renderPreview(items, errors = []) {
          previewItems = items;
          commitBtn.disabled = items.length === 0;
          commitBtn.textContent = items.length
            ? `${formatNumberTr(items.length)} Kitabı Kaydet`
            : 'İçe Aktarmayı Tamamla';

          const existingCnt = items.filter((i) => i.exists).length;
          const newCnt = items.length - existingCnt;

          previewArea.innerHTML = `
            ${
              errors.length
                ? `<div class="alert-box alert-warning">
                    <strong>Uyarılar (${errors.length}):</strong>
                    <ul style="margin:6px 0 0 18px; padding:0;">
                      ${errors.slice(0, 6).map((e) => `<li>${esc(e)}</li>`).join('')}
                      ${errors.length > 6 ? `<li>... ve ${errors.length - 6} uyarı daha</li>` : ''}
                    </ul>
                  </div>`
                : ''
            }
            ${
              items.length
                ? `
                <div style="display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
                  <span class="badge badge-success">Yeni: ${formatNumberTr(newCnt)}</span>
                  <span class="badge badge-warning">Zaten Kayıtlı: ${formatNumberTr(existingCnt)}</span>
                  <span class="badge badge-neutral">Toplam Hazır: ${formatNumberTr(items.length)}</span>
                </div>
                <div class="table-wrap" style="max-height:260px; overflow-y:auto;">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>ISBN</th>
                        <th>Kitap Adı</th>
                        <th>Yazar</th>
                        <th>Bölüm / Raf</th>
                        <th>Adet</th>
                        <th>Durum</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${items
                        .slice(0, 50)
                        .map(
                          (item) => `
                          <tr>
                            <td class="mono">${esc(item.isbn)}</td>
                            <td><strong>${esc(item.book_name)}</strong></td>
                            <td>${esc(item.author || '—')}</td>
                            <td><span class="shelf-tag">${esc(item.section_word)} / ${esc(item.shelf_number)}</span></td>
                            <td class="mono">${item.quantity}</td>
                            <td>${item.exists ? '<span class="badge badge-warning">Mevcut</span>' : '<span class="badge badge-success">Yeni</span>'}</td>
                          </tr>
                        `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
                ${items.length > 50 ? `<p class="form-help" style="margin-top:6px;">İlk 50 satır önizleniyor (toplam ${formatNumberTr(items.length)} kitap kaydedilecek).</p>` : ''}
              `
                : ''
            }
          `;
        }

        // File upload handler
        async function handleFile(file) {
          if (!file) return;
          previewArea.innerHTML = `<div class="empty-state" style="padding:20px;"><div class="spinner"></div><p>Dosya çözümleniyor...</p></div>`;
          const fd = new FormData();
          fd.append('file', file);
          fd.append('default_section_word', document.getElementById('bi-def-section').value);
          fd.append('default_shelf_number', document.getElementById('bi-def-shelf').value);
          fd.append('default_category', document.getElementById('bi-def-category').value);
          try {
            const res = await apiRequest('/api/books/import/preview', { method: 'POST', body: fd });
            renderPreview(res.items, res.errors);
          } catch (err) {
            previewArea.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
          }
        }

        const fileInput = document.getElementById('bi-file-input');
        const dropzone = document.getElementById('bi-dropzone');
        fileInput?.addEventListener('change', (e) => handleFile(e.target.files[0]));
        dropzone?.addEventListener('dragover', (e) => {
          e.preventDefault();
          dropzone.classList.add('dragover');
        });
        dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
        dropzone?.addEventListener('drop', (e) => {
          e.preventDefault();
          dropzone.classList.remove('dragover');
          handleFile(e.dataTransfer.files[0]);
        });

        // Batch ISBN fetch handler
        document.getElementById('btn-batch-isbn-fetch')?.addEventListener('click', async () => {
          const text = document.getElementById('bi-isbn-list').value;
          const isbns = text.split(/[\n,;\s]+/).map((s) => s.trim()).filter(Boolean);
          if (!isbns.length) {
            showToast('En az bir ISBN girin.', 'warning');
            return;
          }
          previewArea.innerHTML = `<div class="empty-state" style="padding:20px;"><div class="spinner"></div><p>${isbns.length} ISBN için kitap bilgileri getiriliyor...</p></div>`;
          try {
            const res = await apiRequest('/api/books/isbn-batch-fetch', {
              method: 'POST',
              body: { isbns },
            });
            const defSec = document.getElementById('bi-def-section').value;
            const defShelf = document.getElementById('bi-def-shelf').value;
            const defCat = document.getElementById('bi-def-category').value;

            const items = [];
            const errors = [];
            for (const r of res.results) {
              if (r.found && r.book && r.book.book_name) {
                items.push({
                  ...r.book,
                  shelf_number: defShelf,
                  section_word: defSec,
                  category: r.book.category || defCat,
                  quantity: 1,
                  exists: Boolean(r.existing_book),
                });
              } else {
                errors.push(`ISBN ${r.isbn}: ${r.error || 'Bulunamadı'}`);
              }
            }
            renderPreview(items, errors);
          } catch (err) {
            previewArea.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
          }
        });

        // Clipboard paste handler
        document.getElementById('btn-parse-book-paste')?.addEventListener('click', async () => {
          const text = document.getElementById('bi-paste-text').value.trim();
          if (!text) {
            showToast('Lütfen tablo verisi yapıştırın.', 'warning');
            return;
          }
          try {
            const res = await apiRequest('/api/books/import/preview', {
              method: 'POST',
              body: {
                text,
                default_section_word: document.getElementById('bi-def-section').value,
                default_shelf_number: document.getElementById('bi-def-shelf').value,
                default_category: document.getElementById('bi-def-category').value,
              },
            });
            renderPreview(res.items, res.errors);
          } catch (err) {
            previewArea.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
          }
        });

        // Commit bulk import
        commitBtn?.addEventListener('click', async () => {
          if (!previewItems.length) return;
          commitBtn.disabled = true;
          commitBtn.textContent = 'Kaydediliyor...';
          try {
            const res = await apiRequest('/api/books/import/commit', {
              method: 'POST',
              body: {
                items: previewItems,
                duplicate_mode: document.getElementById('bi-dup-mode').value,
              },
            });
            showToast(
              `Aktarım tamamlandı: ${res.inserted} eklendi, ${res.updated} güncellendi, ${res.skipped} atlandı.`,
              'success',
              5000
            );
            closeModal();
            reload();
          } catch (err) {
            showToast(err.message, 'error');
            commitBtn.disabled = false;
          }
        });
      },
    });
  }

  reload();
}
