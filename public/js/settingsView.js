import { apiRequest, triggerDownload } from './api.js';
import { closeModal, esc, ICONS, openModal, showToast } from './utils.js';

export function renderSettingsView(container, ctx) {
  if (ctx.account.role !== 'teacher') {
    container.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <h3>Yetkisiz Erişim</h3>
          <p>Ayarlar ve özelleştirme sayfasına yalnızca öğretmen hesapları erişebilir.</p>
        </div>
      </div>
    `;
    return;
  }

  let activeTab = 'general';
  let draft = structuredClone(ctx.settings);

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Ayarlar &amp; Özelleştirme</h1>
        <p>Ödünç sürelerini, kategorileri, raf numaralarını, bölüm kelimelerini, sınıfları ve hesapları özelleştirin.</p>
      </div>
    </div>

    <div class="tabs-bar" id="settings-tabs" role="tablist">
      <button type="button" class="tab-btn active" role="tab" aria-selected="true" data-tab="general">Genel &amp; Ödünç Kuralları</button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="lists">Kategoriler, Raflar, Bölümler &amp; Sınıflar</button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="accounts">Hesaplar &amp; Güvenlik</button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="backup">Yedekleme &amp; Geri Yükleme</button>
      <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="updates">Güncellemeler &amp; Sürüm</button>
    </div>

    <div id="settings-pane"></div>
  `;

  const pane = document.getElementById('settings-pane');

  document.querySelectorAll('#settings-tabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      document.querySelectorAll('#settings-tabs .tab-btn').forEach((b) => {
        const isActive = b.dataset.tab === activeTab;
        b.classList.toggle('active', isActive);
        b.setAttribute('aria-selected', String(isActive));
      });
      renderPane();
    });
  });

  function renderPane() {
    if (activeTab === 'general') renderGeneralTab();
    else if (activeTab === 'lists') renderListsTab();
    else if (activeTab === 'accounts') renderAccountsTab();
    else if (activeTab === 'backup') renderBackupTab();
    else if (activeTab === 'updates') renderUpdatesTab();
  }

  function renderGeneralTab() {
    pane.innerHTML = `
      <form id="settings-general-form" class="card" style="max-width:780px;">
        <div class="card-header"><h2 class="card-title">Kütüphane ve Ödünç Kuralları</h2></div>
        <div class="form-grid">
          <div class="form-group full">
            <label class="form-label" for="sg-name">Okul / Kütüphane Adı</label>
            <input type="text" id="sg-name" class="form-control" required value="${esc(draft.library_name)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sg-stu-days">Öğrenci Ödünç Süresi (Gün)</label>
            <input type="number" id="sg-stu-days" class="form-control" min="1" max="365" value="${draft.student_loan_days}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sg-tch-days">Öğretmen Ödünç Süresi (Gün)</label>
            <input type="number" id="sg-tch-days" class="form-control" min="1" max="365" value="${draft.teacher_loan_days}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sg-stu-max">Öğrenci Aynı Anda En Fazla Kitap</label>
            <input type="number" id="sg-stu-max" class="form-control" min="1" max="50" value="${draft.student_max_books}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sg-tch-max">Öğretmen Aynı Anda En Fazla Kitap</label>
            <input type="number" id="sg-tch-max" class="form-control" min="1" max="100" value="${draft.teacher_max_books}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="sg-ext-days">Süre Uzatma Günü (+Gün)</label>
            <input type="number" id="sg-ext-days" class="form-control" min="1" max="90" value="${draft.extension_days}" />
          </div>
          <div class="form-group full">
            <label class="form-label" for="sg-gbooks-key">Google Books API Anahtarı (İsteğe Bağlı)</label>
            <input type="text" id="sg-gbooks-key" class="form-control mono" value="${esc(draft.google_books_api_key || '')}" placeholder="Boş bırakılabilir (Kitapyurdu + ISBNSearch.org + Open Library anahtarsız çalışır)" />
            <span class="form-help">Çok yüksek sayıda kitap tararken Google Books kotasını artırmak isterseniz ücretsiz API anahtarınızı buraya girebilirsiniz.</span>
          </div>
          <div class="form-group full">
            <label class="switch-row" for="sg-stu-add">
              <div>
                <strong>Nöbetçi Öğrenci Kitap Ekleyebilsin / Düzenleyebilsin</strong>
                <div class="form-help">Açık olduğunda <code>Nöbetçi_öğrenci</code> hesabı yeni kitap ekleyebilir ve düzenleyebilir (silme ve ayarlar yine kilitli kalır).</div>
              </div>
              <input type="checkbox" id="sg-stu-add" ${draft.student_can_add_books ? 'checked' : ''} />
            </label>
          </div>
        </div>
        <div style="margin-top:20px;">
          <button type="submit" class="btn btn-primary">Ayarları Kaydet</button>
        </div>
      </form>
    `;

    document.getElementById('settings-general-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await apiRequest('/api/settings', {
          method: 'PUT',
          body: {
            library_name: document.getElementById('sg-name').value.trim(),
            student_loan_days: parseInt(document.getElementById('sg-stu-days').value, 10),
            teacher_loan_days: parseInt(document.getElementById('sg-tch-days').value, 10),
            student_max_books: parseInt(document.getElementById('sg-stu-max').value, 10),
            teacher_max_books: parseInt(document.getElementById('sg-tch-max').value, 10),
            extension_days: parseInt(document.getElementById('sg-ext-days').value, 10),
            google_books_api_key: document.getElementById('sg-gbooks-key').value.trim(),
            student_can_add_books: document.getElementById('sg-stu-add').checked,
          },
        });
        draft = structuredClone(res.settings);
        ctx.updateSettings(res.settings);
        showToast('Genel ayarlar kaydedildi.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function renderChipEditor(key, title, desc, placeholder, extraHtml = '') {
    const list = draft[key] || [];
    return `
      <section class="card" data-chip-card="${key}">
        <div class="card-header">
          <div>
            <h2 class="card-title">${esc(title)} (${list.length})</h2>
            <p class="form-help" style="margin:2px 0 0;">${esc(desc)}</p>
          </div>
        </div>
        <div class="input-row">
          <input type="text" class="form-control" id="add-input-${key}" placeholder="${esc(placeholder)}" />
          <button type="button" class="btn btn-secondary" data-add-chip="${key}">Ekle</button>
        </div>
        ${extraHtml}
        <div class="chip-list">
          ${list
            .map(
              (item, idx) => `
              <span class="chip">
                <span>${esc(item)}</span>
                <button type="button" class="chip-remove" data-rm-key="${key}" data-rm-idx="${idx}" title="Kaldır">&times;</button>
              </span>
            `
            )
            .join('')}
        </div>
      </section>
    `;
  }

  function renderListsTab() {
    const shelfRangeHelper = `
      <div style="margin-top:10px; padding:10px 12px; background:var(--bg-subtle); border-radius:8px; display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
        <span style="font-size:12.5px; font-weight:600;">Toplu Raf Oluştur:</span>
        <input type="text" id="shelf-prefix" class="form-control" value="R-" style="width:70px; padding:5px 8px;" placeholder="Önek" />
        <input type="number" id="shelf-start" class="form-control" value="1" min="1" max="500" style="width:72px; padding:5px 8px;" />
        <span>—</span>
        <input type="number" id="shelf-end" class="form-control" value="30" min="1" max="500" style="width:72px; padding:5px 8px;" />
        <button type="button" class="btn btn-secondary btn-sm" id="btn-gen-shelves">Rafları Ekle</button>
      </div>
    `;

    pane.innerHTML = `
      <div style="display:flex; justify-content:flex-end; margin-bottom:14px;">
        <button type="button" class="btn btn-primary" id="btn-save-lists">Tüm Özelleştirmeleri Kaydet</button>
      </div>
      <div class="two-col-grid">
        ${renderChipEditor(
          'section_words',
          'Bölüm Kelimeleri',
          'Kitapların kütüphanedeki bölüm isimleri (iade sırasında öğrenciye gösterilir).',
          'Örn: BİLİM KURGU, TARİH...'
        )}
        ${renderChipEditor(
          'shelf_numbers',
          'Raf Numaraları',
          'Kütüphanenizdeki raf kodlarını tek tek veya topluca ekleyin.',
          'Örn: R-21 veya A-05...',
          shelfRangeHelper
        )}
        ${renderChipEditor(
          'categories',
          'Kitap Kategorileri',
          'Katalog filtreleri ve istatistiklerde kullanılan kitap kategorileri.',
          'Örn: Bilim Kurgu, Çizgi Roman...'
        )}
        ${renderChipEditor(
          'classes',
          'Sınıflar',
          'Öğrenci ve öğretmen kayıtlarında kullanılan sınıf/şube listesi.',
          'Örn: Hazırlık-A, 9-E...'
        )}
      </div>
    `;

    const addChip = (key) => {
      const inp = document.getElementById(`add-input-${key}`);
      const val = (inp?.value || '').trim();
      if (!val) return;
      if (!draft[key].includes(val)) {
        draft[key].push(val);
        renderListsTab();
        document.getElementById(`add-input-${key}`)?.focus();
      } else {
        showToast('Bu değer zaten listede var.', 'warning');
      }
    };

    pane.querySelectorAll('[data-add-chip]').forEach((btn) => {
      btn.addEventListener('click', () => addChip(btn.dataset.addChip));
    });
    ['section_words', 'shelf_numbers', 'categories', 'classes'].forEach((key) => {
      document.getElementById(`add-input-${key}`)?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          addChip(key);
        }
      });
    });

    pane.querySelectorAll('[data-rm-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.rmKey;
        const idx = parseInt(btn.dataset.rmIdx, 10);
        draft[key].splice(idx, 1);
        renderListsTab();
      });
    });

    document.getElementById('btn-gen-shelves')?.addEventListener('click', () => {
      const prefix = document.getElementById('shelf-prefix').value;
      const start = Math.max(1, parseInt(document.getElementById('shelf-start').value, 10) || 1);
      const end = Math.min(start + 200, Math.max(start, parseInt(document.getElementById('shelf-end').value, 10) || start));
      let added = 0;
      for (let i = start; i <= end; i++) {
        const label = `${prefix}${String(i).padStart(2, '0')}`;
        if (!draft.shelf_numbers.includes(label)) {
          draft.shelf_numbers.push(label);
          added++;
        }
      }
      showToast(`${added} yeni raf numarası eklendi. Kaydetmeyi unutmayın.`, 'success');
      renderListsTab();
    });

    document.getElementById('btn-save-lists')?.addEventListener('click', async () => {
      try {
        const res = await apiRequest('/api/settings', {
          method: 'PUT',
          body: {
            categories: draft.categories,
            shelf_numbers: draft.shelf_numbers,
            section_words: draft.section_words,
            classes: draft.classes,
          },
        });
        draft = structuredClone(res.settings);
        ctx.updateSettings(res.settings);
        showToast('Kategoriler, raflar, bölümler ve sınıflar kaydedildi.');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  async function renderAccountsTab() {
    pane.innerHTML = `<div class="empty-state"><div class="spinner"></div></div>`;
    try {
      const data = await apiRequest('/api/auth/accounts');
      const studentAcc = data.accounts.find((a) => a.role === 'student');
      const teachers = data.accounts.filter((a) => a.role === 'teacher');

      pane.innerHTML = `
        <div class="two-col-grid">
          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Nöbetçi Öğrenci Hesabı</h2>
                <p class="form-help" style="margin:2px 0 0;">Tüm nöbetçi öğrencilerin ortak kullandığı tek hesap.</p>
              </div>
              <span class="badge badge-warning">Ortak Hesap</span>
            </div>
            <div class="form-group" style="margin-bottom:14px;">
              <label class="form-label">Kullanıcı Adı (Sabit)</label>
              <input type="text" class="form-control mono" readonly value="${esc(studentAcc?.username || 'Nöbetçi_öğrenci')}" />
            </div>
            <form id="form-student-pw" class="form-group">
              <label class="form-label" for="stu-new-pw">Yeni Nöbetçi Öğrenci Şifresi</label>
              <div class="input-row">
                <input type="password" id="stu-new-pw" class="form-control" minlength="4" required placeholder="Yeni şifre girin..." />
                <button type="submit" class="btn btn-primary">Şifreyi Güncelle</button>
              </div>
            </form>
          </section>

          <section class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Yeni Öğretmen Hesabı Oluştur</h2>
                <p class="form-help" style="margin:2px 0 0;">Her öğretmen kendi kullanıcı adı ve şifresiyle giriş yapar.</p>
              </div>
            </div>
            <form id="form-new-teacher" class="form-grid">
              <div class="form-group full">
                <label class="form-label" for="nt-name">Ad Soyad</label>
                <input type="text" id="nt-name" class="form-control" required placeholder="Örn: Ayşe Öztürk" />
              </div>
              <div class="form-group">
                <label class="form-label" for="nt-user">Kullanıcı Adı</label>
                <input type="text" id="nt-user" class="form-control mono" required minlength="3" placeholder="ayse.ozturk" />
              </div>
              <div class="form-group">
                <label class="form-label" for="nt-pw">Şifre (En az 6 karakter)</label>
                <input type="password" id="nt-pw" class="form-control" required minlength="6" placeholder="••••••••" />
              </div>
              <div class="form-group full">
                <button type="submit" class="btn btn-primary">Öğretmen Hesabı Ekle</button>
              </div>
            </form>
          </section>
        </div>

        <section class="card" style="margin-top:20px;">
          <div class="card-header"><h2 class="card-title">Kayıtlı Öğretmen Hesapları (${teachers.length})</h2></div>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Ad Soyad</th>
                  <th>Kullanıcı Adı</th>
                  <th>Durum</th>
                  <th style="text-align:right;">İşlem</th>
                </tr>
              </thead>
              <tbody>
                ${teachers
                  .map(
                    (t) => `
                    <tr>
                      <td><strong>${esc(t.display_name)}</strong></td>
                      <td class="mono">${esc(t.username)}</td>
                      <td>${t.id === ctx.account.id ? '<span class="badge badge-success">Aktif Oturum</span>' : '<span class="badge badge-neutral">Öğretmen</span>'}</td>
                      <td>
                        <div class="table-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-reset-pw="${t.id}" data-acc-name="${esc(t.display_name)}">Şifre Değiştir</button>
                          ${
                            t.id !== ctx.account.id
                              ? `<button type="button" class="btn btn-ghost btn-sm text-danger" data-del-acc="${t.id}" data-acc-name="${esc(t.display_name)}">Sil</button>`
                              : ''
                          }
                        </div>
                      </td>
                    </tr>
                  `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>
      `;

      document.getElementById('form-student-pw')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const pw = document.getElementById('stu-new-pw').value;
        try {
          await apiRequest(`/api/auth/accounts/${studentAcc.id}/password`, {
            method: 'PUT',
            body: { password: pw },
          });
          document.getElementById('stu-new-pw').value = '';
          showToast('Nöbetçi_öğrenci şifresi güncellendi.');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      document.getElementById('form-new-teacher')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiRequest('/api/auth/accounts/teacher', {
            method: 'POST',
            body: {
              display_name: document.getElementById('nt-name').value.trim(),
              username: document.getElementById('nt-user').value.trim(),
              password: document.getElementById('nt-pw').value,
            },
          });
          showToast('Yeni öğretmen hesabı oluşturuldu.');
          renderAccountsTab();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      pane.querySelectorAll('[data-reset-pw]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.resetPw;
          const name = btn.dataset.accName;
          openModal({
            title: `Şifre Değiştir — ${name}`,
            bodyHtml: `
              <form id="reset-pw-form" class="form-group">
                <label class="form-label" for="rp-input">Yeni Şifre (En az 6 karakter)</label>
                <input type="password" id="rp-input" class="form-control" required minlength="6" />
              </form>
            `,
            footerHtml: `
              <button type="button" class="btn btn-secondary" id="rp-cancel">İptal</button>
              <button type="submit" form="reset-pw-form" class="btn btn-primary">Kaydet</button>
            `,
            onMount: () => {
              document.getElementById('rp-cancel')?.addEventListener('click', closeModal);
              document.getElementById('reset-pw-form')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                try {
                  await apiRequest(`/api/auth/accounts/${id}/password`, {
                    method: 'PUT',
                    body: { password: document.getElementById('rp-input').value },
                  });
                  showToast('Şifre güncellendi.');
                  closeModal();
                } catch (err) {
                  showToast(err.message, 'error');
                }
              });
            },
          });
        });
      });

      pane.querySelectorAll('[data-del-acc]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm(`"${btn.dataset.accName}" öğretmen hesabını silmek istediğinize emin misiniz?`)) return;
          try {
            await apiRequest(`/api/auth/accounts/${btn.dataset.delAcc}`, { method: 'DELETE' });
            showToast('Öğretmen hesabı silindi.');
            renderAccountsTab();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      pane.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
    }
  }

  function renderBackupTab() {
    pane.innerHTML = `
      <div class="two-col-grid">
        <section class="card">
          <div class="card-header"><h2 class="card-title">Tam Yedek İndir (.json)</h2></div>
          <p class="text-secondary" style="margin-top:0;">
            Tüm kitaplar, kullanıcılar, ödünç geçmişi ve kütüphane özelleştirmelerini tek bir JSON dosyası olarak bilgisayarınıza yedekleyin.
          </p>
          <button type="button" class="btn btn-primary" id="btn-download-backup">
            ${ICONS.download}
            <span>Yedek Dosyasını İndir</span>
          </button>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Yedekten Geri Yükle</h2></div>
          <div class="alert-box alert-warning">
            Dikkat: Geri yükleme işlemi mevcut kitap, kullanıcı ve ödünç tablolarını yedek dosyasındaki verilerle değiştirir.
          </div>
          <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:14px;">
            <label for="restore-file-input" class="btn btn-secondary btn-sm" style="cursor:pointer;">
              ${ICONS.upload}
              <span>Yedek Dosyası Seç (.json)</span>
            </label>
            <input type="file" id="restore-file-input" accept=".json" style="display:none;" />
            <span id="restore-file-label" class="text-muted" style="font-size:13px;">Henüz dosya seçilmedi</span>
          </div>
          <button type="button" class="btn btn-danger" id="btn-restore-backup">Seçili Yedeği Geri Yükle</button>
        </section>
      </div>
    `;

    document.getElementById('restore-file-input')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      const lbl = document.getElementById('restore-file-label');
      if (lbl) lbl.textContent = f ? f.name : 'Henüz dosya seçilmedi';
    });

    document.getElementById('btn-download-backup')?.addEventListener('click', () => {
      triggerDownload('/api/settings/backup');
    });

    document.getElementById('btn-restore-backup')?.addEventListener('click', async () => {
      const file = document.getElementById('restore-file-input')?.files?.[0];
      if (!file) {
        showToast('Lütfen bir .json yedek dosyası seçin.', 'warning');
        return;
      }
      if (!confirm('Mevcut tüm veriler yedek dosyasındaki verilerle değiştirilecek. Devam etmek istiyor musunuz?')) {
        return;
      }
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const res = await apiRequest('/api/settings/restore', { method: 'POST', body: json });
        showToast(
          `Geri yükleme tamamlandı: ${res.restored.books} kitap, ${res.restored.users} kullanıcı, ${res.restored.loaned_books} ödünç kaydı.`,
          'success',
          5000
        );
        const refreshed = await apiRequest('/api/settings');
        ctx.updateSettings(refreshed.settings);
        ctx.refreshOverdueBadge();
      } catch (err) {
        showToast(err.message, 'error', 5000);
      }
    });
  }

  async function renderUpdatesTab() {
    const desktop = window.kutuphaneDesktop;
    let version = '1.0.0';
    let dbPath = 'Yerel SQLite (data/library.db)';
    let uState = { status: 'idle', message: '' };

    try {
      if (desktop?.isDesktop) {
        const info = await desktop.getAppInfo();
        version = info.version || version;
        dbPath = info.dbPath || dbPath;
        uState = info.updateState || uState;
      } else {
        const health = await apiRequest('/api/health');
        if (health.version) version = health.version;
      }
    } catch {
      // fallback to defaults
    }

    const renderStatusHtml = (st) => {
      if (!st || st.status === 'idle') {
        return `<p class="text-secondary" style="margin:0;">Yeni sürümleri ve hata düzeltmelerini tek tıkla kontrol edebilirsiniz.</p>`;
      }
      if (st.status === 'checking') {
        return `<p style="margin:0;"><span class="spinner spinner-sm"></span> ${esc(st.message)}</p>`;
      }
      if (st.status === 'available') {
        return `
          <div class="alert-box alert-info" style="margin:0 0 12px;">
            <strong>${esc(st.message)}</strong>
          </div>
          <button type="button" class="btn btn-primary" id="btn-st-dl-update">Güncellemeyi İndir</button>
        `;
      }
      if (st.status === 'downloading') {
        return `
          <p style="margin:0 0 8px;"><strong>${esc(st.message)}</strong></p>
          <div class="bar-track"><div class="bar-fill" style="width:${Number(st.percent || 0)}%"></div></div>
        `;
      }
      if (st.status === 'downloaded') {
        return `
          <div class="alert-box alert-info" style="margin:0 0 12px;">
            <strong>${esc(st.message)}</strong>
          </div>
          <button type="button" class="btn btn-warm" id="btn-st-install-update">Yeniden Başlat ve Kur</button>
        `;
      }
      if (st.status === 'not-available') {
        return `<div class="alert-box alert-info" style="margin:0;">${esc(st.message)}</div>`;
      }
      return `
        <div class="alert-box alert-warning" style="margin:0;">
          <div><strong>${esc(st.message)}</strong></div>
          ${st.detail ? `<div class="mono" style="margin-top:6px; font-size:11.5px; opacity:0.85; word-break:break-word;">Detay: ${esc(st.detail)}</div>` : ''}
        </div>
      `;
    };

    pane.innerHTML = `
      <div class="two-col-grid">
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Uygulama Sürümü &amp; Otomatik Güncelleme</h2>
              <p class="form-help" style="margin:2px 0 0;">Ücretsiz GitHub Releases üzerinden otomatik güncelleme desteği.</p>
            </div>
            <span class="badge badge-accent mono">v${esc(version)}</span>
          </div>

          <div id="updates-status-box" style="margin-bottom:16px;">
            ${renderStatusHtml(uState)}
          </div>

          <div style="display:flex; flex-wrap:wrap; gap:8px;">
            ${
              desktop?.isDesktop
                ? `<button type="button" class="btn btn-primary" id="btn-check-updates">Güncellemeleri Kontrol Et</button>`
                : `<span class="badge badge-neutral">Tarayıcı Modu (Otomatik güncelleme .exe sürümünde aktiftir)</span>`
            }
            <button type="button" class="btn btn-secondary" id="btn-test-network">İnternet Bağlantısını Test Et</button>
            <a class="btn btn-secondary" href="https://github.com/mehmet-arch/trying-new-thnigs/releases" target="_blank" rel="noopener">
              GitHub Sürümlerini Gör
            </a>
          </div>
          <div id="network-test-results" style="margin-top:14px;"></div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Veritabanı Güvenliği</h2></div>
          <p class="text-secondary" style="margin-top:0;">
            Güncelleme yapıldığında okulunuzun kitapları, kullanıcıları ve ödünç geçmişi <strong>kesinlikle silinmez</strong>.
            Veritabanı uygulama klasöründen bağımsız güvenli bir konumda tutulur:
          </p>
          <div class="mono" style="padding:10px 12px; background:var(--bg-subtle); border-radius:8px; font-size:12px; word-break:break-all; margin-bottom:14px;">
            ${esc(dbPath)}
          </div>
          ${
            desktop?.isDesktop
              ? `<button type="button" class="btn btn-secondary btn-sm" id="btn-open-db-folder">Veritabanı Klasörünü Aç</button>`
              : ''
          }
        </section>
      </div>
    `;

    const bindUpdateActions = () => {
      document.getElementById('btn-st-dl-update')?.addEventListener('click', () => {
        desktop?.downloadUpdate();
      });
      document.getElementById('btn-st-install-update')?.addEventListener('click', () => {
        desktop?.installUpdate();
      });
    };
    bindUpdateActions();

    document.getElementById('btn-check-updates')?.addEventListener('click', async () => {
      await desktop?.checkForUpdates();
    });
    document.getElementById('btn-open-db-folder')?.addEventListener('click', () => {
      desktop?.openDataFolder();
    });

    document.getElementById('btn-test-network')?.addEventListener('click', async () => {
      const btn = document.getElementById('btn-test-network');
      const box = document.getElementById('network-test-results');
      btn.disabled = true;
      box.innerHTML = `<div class="form-help"><span class="spinner spinner-sm"></span> Kaynaklar test ediliyor...</div>`;
      try {
        const res = await apiRequest('/api/settings/network-test');
        box.innerHTML = `
          <div style="display:grid; gap:6px;">
            ${res.checks
              .map(
                (c) => `
                <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; background:var(--bg-subtle); border-radius:8px; font-size:12.5px;">
                  <strong>${esc(c.name)}</strong>
                  <span class="badge ${c.ok ? 'badge-success' : 'badge-danger'} mono">${esc(c.status)} (${c.ms} ms)</span>
                </div>
              `
              )
              .join('')}
          </div>
        `;
      } catch (err) {
        box.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
      } finally {
        btn.disabled = false;
      }
    });

    const onLiveStatus = (ev) => {
      const box = document.getElementById('updates-status-box');
      if (!box) {
        window.removeEventListener('kutuphane-update-status', onLiveStatus);
        return;
      }
      box.innerHTML = renderStatusHtml(ev.detail);
      bindUpdateActions();
    };
    window.addEventListener('kutuphane-update-status', onLiveStatus);
  }

  renderPane();
}
