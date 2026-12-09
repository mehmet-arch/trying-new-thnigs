import { apiRequest, triggerDownload } from './api.js';
import {
  debounce,
  esc,
  formatDateTr,
  formatNumberTr,
  ICONS,
  renderShelfPlacementModal,
  showToast,
} from './utils.js';

export function renderLoansView(container, ctx) {
  const state = {
    page: 1,
    limit: 30,
    status: 'active',
    q: '',
  };

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Ödünç Kayıtları &amp; Gecikenler</h1>
        <p>Tüm aktif ödünçler, geciken kitaplar ve iade geçmişi. Her kayıt kitabın raf ve bölüm bilgisini saklar.</p>
      </div>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" id="btn-export-loans">
          ${ICONS.download}
          <span>Excel Dışa Aktar</span>
        </button>
        <button type="button" class="btn btn-primary" id="btn-new-loan-desk">
          ${ICONS.arrowOut}
          <span>Ödünç / İade Masasına Git</span>
        </button>
      </div>
    </div>

    <div class="tabs-bar" id="loans-status-tabs">
      <button type="button" class="tab-btn active" data-status="active">Aktif Ödünçler</button>
      <button type="button" class="tab-btn" data-status="overdue">Gecikenler</button>
      <button type="button" class="tab-btn" data-status="returned">İade Edilenler</button>
      <button type="button" class="tab-btn" data-status="all">Tüm Kayıtlar</button>
    </div>

    <div class="toolbar">
      <div class="search-box">
        ${ICONS.search}
        <input type="text" id="loans-search" placeholder="Öğrenci adı, okul no, kitap adı, ISBN, raf veya bölüm ara..." />
      </div>
    </div>

    <div id="loans-table-area">
      <div class="empty-state"><div class="spinner"></div></div>
    </div>
  `;

  const tableArea = document.getElementById('loans-table-area');
  document.getElementById('btn-export-loans')?.addEventListener('click', () => {
    triggerDownload('/api/loans/export');
  });
  document.getElementById('btn-new-loan-desk')?.addEventListener('click', () => ctx.navigate('desk'));

  document.querySelectorAll('#loans-status-tabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.status = btn.dataset.status;
      state.page = 1;
      document.querySelectorAll('#loans-status-tabs .tab-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.status === state.status);
      });
      reload();
    });
  });

  const debouncedSearch = debounce((val) => {
    state.q = val;
    state.page = 1;
    reload();
  }, 200);
  document.getElementById('loans-search')?.addEventListener('input', (e) => debouncedSearch(e.target.value));

  async function reload() {
    const params = new URLSearchParams({
      page: String(state.page),
      limit: String(state.limit),
      status: state.status,
      q: state.q,
    });
    try {
      const data = await apiRequest(`/api/loans?${params.toString()}`);
      renderTable(data);
    } catch (err) {
      tableArea.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
    }
  }

  function renderTable({ loans, pagination }) {
    if (!loans.length) {
      tableArea.innerHTML = `
        <div class="card">
          <div class="empty-state">
            <h3>Kayıt bulunamadı</h3>
            <p>Seçili filtrede ödünç kaydı yok.</p>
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
              <th>Kullanıcı (Okul No)</th>
              <th>Kitap (ISBN)</th>
              <th>Hatırlanan Raf / Bölüm</th>
              <th>Ödünç Tarihi</th>
              <th>Son Teslim</th>
              <th>Durum</th>
              <th style="text-align:right;">İşlem</th>
            </tr>
          </thead>
          <tbody>
            ${loans
              .map(
                (l) => `
                <tr class="${l.is_overdue ? 'row-overdue' : ''}">
                  <td>
                    <div class="book-title-cell">${esc(l.first_name)} ${esc(l.last_name)}</div>
                    <div class="book-sub-cell"><span class="mono">${esc(l.school_number)}</span> • ${esc(l.class_name || l.user_type)}</div>
                  </td>
                  <td>
                    <div class="book-title-cell">${esc(l.book_name)}</div>
                    <div class="book-sub-cell mono">${esc(l.isbn)}</div>
                  </td>
                  <td>
                    <span class="shelf-tag">${esc(l.section_word || '—')} <span class="shelf-sep">/</span> ${esc(l.shelf_number || '—')}</span>
                  </td>
                  <td>
                    <div>${formatDateTr(l.loan_date)}</div>
                    <div class="book-sub-cell">${esc(l.loaned_by || '')}</div>
                  </td>
                  <td>
                    <strong>${formatDateTr(l.due_date)}</strong>
                    ${l.return_date ? `<div class="book-sub-cell text-success">İade: ${formatDateTr(l.return_date)}</div>` : ''}
                  </td>
                  <td>
                    ${
                      l.status === 'iade_edildi'
                        ? '<span class="badge badge-success">İade Edildi</span>'
                        : l.is_overdue
                        ? `<span class="badge badge-danger">${l.overdue_days} gün gecikmiş</span>`
                        : `<span class="badge badge-accent">${l.days_remaining} gün kaldı</span>`
                    }
                  </td>
                  <td>
                    <div class="table-actions">
                      ${
                        l.status === 'odunc'
                          ? `
                          <button type="button" class="btn btn-secondary btn-sm" data-extend="${l.id}">+${ctx.settings.extension_days}g</button>
                          <button type="button" class="btn btn-warm btn-sm" data-return="${l.id}">İade Al</button>
                        `
                          : `<span class="text-muted" style="font-size:12px;">${esc(l.returned_by || 'Tamamlandı')}</span>`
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
        <div>Toplam <strong>${formatNumberTr(pagination.total)}</strong> kayıt • Sayfa ${pagination.page} / ${pagination.totalPages}</div>
        <div class="pagination-controls">
          <button type="button" class="btn btn-secondary btn-sm" id="loans-prev" ${pagination.page <= 1 ? 'disabled' : ''}>Önceki</button>
          <button type="button" class="btn btn-secondary btn-sm" id="loans-next" ${pagination.page >= pagination.totalPages ? 'disabled' : ''}>Sonraki</button>
        </div>
      </div>
    `;

    document.getElementById('loans-prev')?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        reload();
      }
    });
    document.getElementById('loans-next')?.addEventListener('click', () => {
      if (state.page < pagination.totalPages) {
        state.page++;
        reload();
      }
    });

    tableArea.querySelectorAll('[data-return]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await apiRequest(`/api/loans/${btn.dataset.return}/return`, { method: 'POST' });
          renderShelfPlacementModal(res.placement, res.loan);
          reload();
          ctx.refreshOverdueBadge();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    tableArea.querySelectorAll('[data-extend]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const res = await apiRequest(`/api/loans/${btn.dataset.extend}/extend`, { method: 'POST' });
          showToast(`Süre uzatıldı. Yeni son teslim: ${formatDateTr(res.due_date)}`);
          reload();
          ctx.refreshOverdueBadge();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  reload();
}
