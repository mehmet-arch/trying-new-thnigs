import { apiRequest, triggerDownload } from './api.js';
import {
  buildOptionsHtml,
  closeModal,
  debounce,
  esc,
  formatDateTr,
  formatNumberTr,
  ICONS,
  openModal,
  showToast,
} from './utils.js';

export function renderUsersView(container, ctx) {
  const isTeacher = ctx.account.role === 'teacher';

  const state = {
    page: 1,
    limit: 30,
    q: '',
    user_type: '',
    class_name: '',
    gender: '',
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Kullanıcılar (Öğrenci &amp; Öğretmen)</h1>
        <p>Kütüphane üyelerini görüntüleyin, okul numarasına göre arayın veya e-Okul / Excel listelerinden toplu aktarın.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="btn-export-users">
          ${ICONS.download}
          <span>Excel Dışa Aktar</span>
        </button>
        ${
          isTeacher
            ? `
            <button type="button" class="btn btn-secondary" id="btn-bulk-users">
              ${ICONS.upload}
              <span>Toplu Ekle (Excel / e-Okul / Yapıştır)</span>
            </button>
            <button type="button" class="btn btn-primary" id="btn-add-user">
              ${ICONS.plus}
              <span>Yeni Kullanıcı Ekle</span>
            </button>
          `
            : ''
        }
      </div>
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ICONS.search}
        <input type="text" id="users-search" placeholder="Okul numarası, ad, soyad veya sınıf ara..." />
      </div>
      <select id="users-filter-type" class="filter-select">
        <option value="">Tüm Türler</option>
        <option value="Öğrenci">Öğrenci</option>
        <option value="Öğretmen">Öğretmen</option>
      </select>
      <select id="users-filter-class" class="filter-select">
        ${buildOptionsHtml(ctx.settings.classes, '', true, 'Tüm Sınıflar')}
      </select>
      <select id="users-filter-gender" class="filter-select">
        <option value="">Tüm Cinsiyetler</option>
        <option value="Kız">Kız</option>
        <option value="Erkek">Erkek</option>
        <option value="Belirtilmemiş">Belirtilmemiş</option>
      </select>
    </div>

    <div id="users-table-area">
      <div class="empty-state"><div class="spinner"></div></div>
    </div>
  `;

  const searchInput = document.getElementById('users-search');
  const typeSel = document.getElementById('users-filter-type');
  const classSel = document.getElementById('users-filter-class');
  const genderSel = document.getElementById('users-filter-gender');
  const tableArea = document.getElementById('users-table-area');

  document.getElementById('btn-export-users')?.addEventListener('click', () => {
    triggerDownload('/api/users/export');
  });
  document.getElementById('btn-add-user')?.addEventListener('click', () => openUserModal(null));
  document.getElementById('btn-bulk-users')?.addEventListener('click', () => openBulkUsersModal());

  const reload = async () => {
    const params = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
      q: state.q,
      user_type: state.user_type,
      class_name: state.class_name,
      gender: state.gender,
    });
    try {
      const data = await apiRequest(`/api/users?${params.toString()}`);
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
  typeSel.addEventListener('change', (e) => {
    state.user_type = e.target.value;
    state.page = 1;
    reload();
  });
  classSel.addEventListener('change', (e) => {
    state.class_name = e.target.value;
    state.page = 1;
    reload();
  });
  genderSel.addEventListener('change', (e) => {
    state.gender = e.target.value;
    state.page = 1;
    reload();
  });

  function renderTable({ users, pagination }) {
    if (!users.length) {
      tableArea.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <h3>Kullanıcı bulunamadı</h3>
            <p>Filtreleri temizleyin veya yeni öğrenci/öğretmen ekleyin.</p>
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
              <th>Okul No</th>
              <th>Ad Soyad</th>
              <th>Cinsiyet</th>
              <th>Sınıf</th>
              <th>Kullanıcı Türü</th>
              <th>Aktif Ödünç</th>
              <th style="text-align:right;">İşlem</th>
            </tr>
          </thead>
          <tbody>
            ${users
              .map(
                (u) => `
                <tr>
                  <td class="mono"><strong>${esc(u.school_number)}</strong></td>
                  <td><div class="book-title-cell">${esc(u.first_name)} ${esc(u.last_name)}</div></td>
                  <td>${esc(u.gender)}</td>
                  <td><span class="badge badge-neutral">${esc(u.class_name || '—')}</span></td>
                  <td>
                    <span class="badge ${u.user_type === 'Öğretmen' ? 'badge-accent' : 'badge-neutral'}">
                      ${esc(u.user_type)}
                    </span>
                  </td>
                  <td>
                    <span class="badge ${u.active_loans > 0 ? 'badge-warning' : 'badge-success'}">
                      ${u.active_loans} kitap
                    </span>
                  </td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-user-loans="${esc(u.school_number)}">Geçmiş</button>
                      ${
                        isTeacher
                          ? `
                          <button type="button" class="btn btn-secondary btn-sm" data-edit-user="${esc(u.school_number)}">Düzenle</button>
                          <button type="button" class="btn btn-ghost btn-sm text-danger" data-del-user="${esc(u.school_number)}" data-del-name="${esc(u.first_name + ' ' + u.last_name)}">Sil</button>
                        `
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
      <div class="pagination-bar">
        <div>Toplam <strong>${formatNumberTr(pagination.total)}</strong> kullanıcı • Sayfa ${pagination.page} / ${pagination.totalPages}</div>
        <div class="pagination-controls">
          <button type="button" class="btn btn-secondary btn-sm" id="users-prev" ${pagination.page <= 1 ? 'disabled' : ''}>Önceki</button>
          <button type="button" class="btn btn-secondary btn-sm" id="users-next" ${pagination.page >= pagination.totalPages ? 'disabled' : ''}>Sonraki</button>
        </div>
      </div>
    `;

    document.getElementById('users-prev')?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        reload();
      }
    });
    document.getElementById('users-next')?.addEventListener('click', () => {
      if (state.page < pagination.totalPages) {
        state.page++;
        reload();
      }
    });

    tableArea.querySelectorAll('[data-user-loans]').forEach((btn) => {
      btn.addEventListener('click', () => openUserLoansModal(btn.dataset.userLoans));
    });

    tableArea.querySelectorAll('[data-edit-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = users.find((u) => u.school_number === btn.dataset.editUser);
        if (found) openUserModal(found);
      });
    });

    tableArea.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const num = btn.dataset.delUser;
        const name = btn.dataset.delName;
        if (!confirm(`"${name}" (${num}) kullanıcısını silmek istediğinize emin misiniz?`)) return;
        try {
          await apiRequest(`/api/users/${encodeURIComponent(num)}`, { method: 'DELETE' });
          showToast('Kullanıcı silindi.');
          reload();
        } catch (err) {
          if (err.data?.has_history) {
            if (confirm(`${err.message}\n\nGeçmiş ödünç kayıtlarıyla birlikte silinsin mi?`)) {
              try {
                await apiRequest(`/api/users/${encodeURIComponent(num)}?force=1`, { method: 'DELETE' });
                showToast('Kullanıcı ve geçmiş kayıtları silindi.');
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

  async function openUserLoansModal(schoolNumber) {
    try {
      const data = await apiRequest(`/api/users/${encodeURIComponent(schoolNumber)}/loans`);
      const u = data.user;
      openModal({
        title: `${u.first_name} ${u.last_name} (${u.school_number}) — Ödünç Geçmişi`,
        large: true,
        bodyHtml: data.loans.length
          ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Kitap</th>
                    <th>Raf / Bölüm</th>
                    <th>Ödünç Tarihi</th>
                    <th>Son Teslim</th>
                    <th>İade Tarihi</th>
                    <th>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.loans
                    .map(
                      (l) => `
                      <tr class="${l.is_overdue ? 'row-overdue' : ''}">
                        <td>
                          <strong>${esc(l.book_name)}</strong>
                          <div class="book-sub-cell mono">${esc(l.isbn)}</div>
                        </td>
                        <td><span class="shelf-tag">${esc(l.section_word)} / ${esc(l.shelf_number)}</span></td>
                        <td>${formatDateTr(l.loan_date)}</td>
                        <td>${formatDateTr(l.due_date)}</td>
                        <td>${formatDateTr(l.return_date)}</td>
                        <td>
                          ${
                            l.status === 'iade_edildi'
                              ? '<span class="badge badge-success">İade Edildi</span>'
                              : l.is_overdue
                              ? '<span class="badge badge-danger">Gecikmiş</span>'
                              : '<span class="badge badge-accent">Ödünçte</span>'
                          }
                        </td>
                      </tr>
                    `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
          : `<div class="empty-state"><h3>Henüz ödünç kaydı yok</h3><p>Bu kullanıcı henüz kütüphaneden kitap almamış.</p></div>`,
        footerHtml: `<button type="button" class="btn btn-secondary" id="ul-close">Kapat</button>`,
        onMount: () => document.getElementById('ul-close')?.addEventListener('click', closeModal),
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function openUserModal(user) {
    const isEdit = Boolean(user);
    const classes = ctx.settings.classes || [];

    openModal({
      title: isEdit ? 'Kullanıcıyı Düzenle' : 'Yeni Kullanıcı Ekle',
      bodyHtml: `
        <form id="user-form" class="form-grid">
          <div class="form-group">
            <label class="form-label" for="uf-num">Okul Numarası <span class="req">*</span></label>
            <input type="text" id="uf-num" class="form-control mono" required value="${esc(user?.school_number || '')}" placeholder="Örn: 1453 veya OGR-05" />
          </div>
          <div class="form-group">
            <label class="form-label" for="uf-type">Kullanıcı Türü <span class="req">*</span></label>
            <select id="uf-type" class="form-control" required>
              <option value="Öğrenci" ${(!user || user.user_type === 'Öğrenci') ? 'selected' : ''}>Öğrenci</option>
              <option value="Öğretmen" ${user?.user_type === 'Öğretmen' ? 'selected' : ''}>Öğretmen</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="uf-first">Ad <span class="req">*</span></label>
            <input type="text" id="uf-first" class="form-control" required value="${esc(user?.first_name || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="uf-last">Soyad <span class="req">*</span></label>
            <input type="text" id="uf-last" class="form-control" required value="${esc(user?.last_name || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="uf-gender">Cinsiyet</label>
            <select id="uf-gender" class="form-control">
              <option value="Kız" ${user?.gender === 'Kız' ? 'selected' : ''}>Kız</option>
              <option value="Erkek" ${user?.gender === 'Erkek' ? 'selected' : ''}>Erkek</option>
              <option value="Belirtilmemiş" ${(!user || user.gender === 'Belirtilmemiş') ? 'selected' : ''}>Belirtilmemiş</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="uf-class">Sınıf</label>
            <select id="uf-class" class="form-control">
              ${buildOptionsHtml(classes, user?.class_name || classes[0] || '', true, 'Seçiniz...')}
            </select>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" class="btn btn-secondary" id="uf-cancel">İptal</button>
        <button type="submit" form="user-form" class="btn btn-primary" id="uf-save">
          ${isEdit ? 'Güncelle' : 'Kullanıcıyı Kaydet'}
        </button>
      `,
      onMount: () => {
        document.getElementById('uf-cancel')?.addEventListener('click', closeModal);
        document.getElementById('uf-type')?.addEventListener('change', (e) => {
          if (e.target.value === 'Öğretmen') {
            const cSel = document.getElementById('uf-class');
            if ([...cSel.options].some((o) => o.value === 'Öğretmen')) cSel.value = 'Öğretmen';
          }
        });
        document.getElementById('user-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const saveBtn = document.getElementById('uf-save');
          saveBtn.disabled = true;
          const payload = {
            school_number: document.getElementById('uf-num').value.trim(),
            first_name: document.getElementById('uf-first').value.trim(),
            last_name: document.getElementById('uf-last').value.trim(),
            gender: document.getElementById('uf-gender').value,
            class_name: document.getElementById('uf-class').value,
            user_type: document.getElementById('uf-type').value,
          };
          try {
            if (isEdit) {
              await apiRequest(`/api/users/${encodeURIComponent(user.school_number)}`, {
                method: 'PUT',
                body: payload,
              });
              showToast('Kullanıcı bilgileri güncellendi.');
            } else {
              await apiRequest('/api/users', { method: 'POST', body: payload });
              showToast('Yeni kullanıcı eklendi.');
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

  function openBulkUsersModal() {
    let previewItems = [];
    const classes = ctx.settings.classes || [];

    openModal({
      title: 'Toplu Kullanıcı Ekleme (Excel / e-Okul / CSV / Yapıştır)',
      large: true,
      bodyHtml: `
        <div class="tabs-bar" id="user-import-tabs">
          <button type="button" class="tab-btn active" data-tab="excel">1. Excel / e-Okul / CSV Dosyası</button>
          <button type="button" class="tab-btn" data-tab="paste">2. Excel'den Kopyala-Yapıştır</button>
        </div>

        <div class="form-grid" style="margin-bottom:16px;">
          <div class="form-group">
            <label class="form-label">Varsayılan Kullanıcı Türü</label>
            <select id="ui-def-type" class="form-control">
              <option value="Öğrenci">Öğrenci</option>
              <option value="Öğretmen">Öğretmen</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Varsayılan Sınıf (Dosyada yoksa)</label>
            <select id="ui-def-class" class="form-control">
              ${buildOptionsHtml(classes, '', true, 'Boş bırak / Dosyadan al')}
            </select>
          </div>
        </div>

        <div id="ui-pane-excel">
          <div style="display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:10px; margin-bottom:12px;">
            <span class="text-secondary" style="font-size:13.5px;">e-Okul öğrenci listeleri (Okul No, Adı Soyadı, Cinsiyeti, Sınıfı) otomatik eşleştirilir.</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-dl-user-tpl">
              ${ICONS.download}
              <span>Örnek Excel Şablonu İndir</span>
            </button>
          </div>
          <label class="dropzone" id="ui-dropzone" style="display:block;">
            <input type="file" id="ui-file-input" accept=".xlsx,.csv,.tsv,.txt" style="display:none;" />
            <div style="font-weight:700; margin-bottom:4px;">Excel (.xlsx) veya CSV dosyası seçin ya da sürükleyin</div>
            <div class="text-muted" style="font-size:13px;">K/E veya Kız/Erkek cinsiyet formatları ve birleşik "Ad Soyad" sütunları desteklenir.</div>
          </label>
        </div>

        <div id="ui-pane-paste" style="display:none;">
          <div class="form-group">
            <label class="form-label" for="ui-paste-text">Excel veya e-Okul'dan kopyaladığınız satırları yapıştırın</label>
            <textarea id="ui-paste-text" class="form-control mono" rows="6"
              placeholder="Okul No&#9;Ad&#9;Soyad&#9;Cinsiyet&#9;Sınıf&#9;Kullanıcı Türü&#10;1453&#9;Ahmet&#9;Yılmaz&#9;Erkek&#9;10-A&#9;Öğrenci"></textarea>
          </div>
          <div style="margin-top:10px;">
            <button type="button" class="btn btn-primary" id="btn-parse-user-paste">Önizleme Oluştur</button>
          </div>
        </div>

        <div id="ui-preview-area" style="margin-top:18px;"></div>
      `,
      footerHtml: `
        <select id="ui-dup-mode" class="filter-select" style="margin-right:auto; min-width:220px;">
          <option value="skip">Mevcut Okul No varsa: Atla</option>
          <option value="update">Mevcut Okul No varsa: Bilgileri Güncelle</option>
        </select>
        <button type="button" class="btn btn-secondary" id="ui-cancel">Kapat</button>
        <button type="button" class="btn btn-primary" id="ui-commit" disabled>İçe Aktarmayı Tamamla</button>
      `,
      onMount: () => {
        const previewArea = document.getElementById('ui-preview-area');
        const commitBtn = document.getElementById('ui-commit');
        document.getElementById('ui-cancel')?.addEventListener('click', closeModal);
        document.getElementById('btn-dl-user-tpl')?.addEventListener('click', () => {
          triggerDownload('/api/users/template');
        });

        document.querySelectorAll('#user-import-tabs .tab-btn').forEach((b) => {
          b.addEventListener('click', () => {
            const tab = b.dataset.tab;
            document.querySelectorAll('#user-import-tabs .tab-btn').forEach((x) => {
              x.classList.toggle('active', x.dataset.tab === tab);
            });
            document.getElementById('ui-pane-excel').style.display = tab === 'excel' ? '' : 'none';
            document.getElementById('ui-pane-paste').style.display = tab === 'paste' ? '' : 'none';
          });
        });

        function renderPreview(items, errors = []) {
          previewItems = items;
          commitBtn.disabled = items.length === 0;
          commitBtn.textContent = items.length
            ? `${formatNumberTr(items.length)} Kullanıcıyı Kaydet`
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
                    </ul>
                  </div>`
                : ''
            }
            ${
              items.length
                ? `
                <div style="display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
                  <span class="badge badge-success">Yeni: ${formatNumberTr(newCnt)}</span>
                  <span class="badge badge-warning">Mevcut: ${formatNumberTr(existingCnt)}</span>
                  <span class="badge badge-neutral">Toplam: ${formatNumberTr(items.length)}</span>
                </div>
                <div class="table-wrap" style="max-height:260px; overflow-y:auto;">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Okul No</th>
                        <th>Ad Soyad</th>
                        <th>Cinsiyet</th>
                        <th>Sınıf</th>
                        <th>Tür</th>
                        <th>Durum</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${items
                        .slice(0, 50)
                        .map(
                          (item) => `
                          <tr>
                            <td class="mono">${esc(item.school_number)}</td>
                            <td><strong>${esc(item.first_name)} ${esc(item.last_name)}</strong></td>
                            <td>${esc(item.gender)}</td>
                            <td>${esc(item.class_name || '—')}</td>
                            <td>${esc(item.user_type)}</td>
                            <td>${item.exists ? '<span class="badge badge-warning">Mevcut</span>' : '<span class="badge badge-success">Yeni</span>'}</td>
                          </tr>
                        `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
                : ''
            }
          `;
        }

        async function handleFile(file) {
          if (!file) return;
          previewArea.innerHTML = `<div class="empty-state" style="padding:20px;"><div class="spinner"></div><p>Dosya çözümleniyor...</p></div>`;
          const fd = new FormData();
          fd.append('file', file);
          fd.append('default_user_type', document.getElementById('ui-def-type').value);
          fd.append('default_class_name', document.getElementById('ui-def-class').value);
          try {
            const res = await apiRequest('/api/users/import/preview', { method: 'POST', body: fd });
            renderPreview(res.items, res.errors);
          } catch (err) {
            previewArea.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
          }
        }

        const fileInput = document.getElementById('ui-file-input');
        const dropzone = document.getElementById('ui-dropzone');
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

        document.getElementById('btn-parse-user-paste')?.addEventListener('click', async () => {
          const text = document.getElementById('ui-paste-text').value.trim();
          if (!text) {
            showToast('Lütfen tablo verisi yapıştırın.', 'warning');
            return;
          }
          try {
            const res = await apiRequest('/api/users/import/preview', {
              method: 'POST',
              body: {
                text,
                default_user_type: document.getElementById('ui-def-type').value,
                default_class_name: document.getElementById('ui-def-class').value,
              },
            });
            renderPreview(res.items, res.errors);
          } catch (err) {
            previewArea.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
          }
        });

        commitBtn?.addEventListener('click', async () => {
          if (!previewItems.length) return;
          commitBtn.disabled = true;
          commitBtn.textContent = 'Kaydediliyor...';
          try {
            const res = await apiRequest('/api/users/import/commit', {
              method: 'POST',
              body: {
                items: previewItems,
                duplicate_mode: document.getElementById('ui-dup-mode').value,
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
