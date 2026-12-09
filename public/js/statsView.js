import { apiRequest } from './api.js';
import { esc, formatNumberTr } from './utils.js';

export async function renderStatsView(container) {
  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>İstatistikler &amp; Raporlar</h1>
        <p>Kütüphane koleksiyonu, okuma alışkanlıkları ve bölüm dağılımı özeti.</p>
      </div>
    </div>
    <div id="stats-content"><div class="empty-state"><div class="spinner"></div></div></div>
  `;

  const content = document.getElementById('stats-content');
  try {
    const data = await apiRequest('/api/settings/stats');
    const s = data.summary;

    const maxCat = Math.max(1, ...data.by_category.map((c) => Number(c.copies || 0)));
    const maxSec = Math.max(1, ...data.by_section.map((c) => Number(c.copies || 0)));

    content.innerHTML = `
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-label">Toplam Kitap (Nüsha)</div>
          <div class="kpi-value">${formatNumberTr(s.total_copies)}</div>
          <div class="kpi-sub">${formatNumberTr(s.unique_titles)} farklı eser • ${formatNumberTr(s.available_copies)} müsait</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Kayıtlı Kullanıcı</div>
          <div class="kpi-value">${formatNumberTr(s.total_users)}</div>
          <div class="kpi-sub">${formatNumberTr(s.student_count)} öğrenci • ${formatNumberTr(s.teacher_count)} öğretmen</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Aktif Ödünç</div>
          <div class="kpi-value">${formatNumberTr(s.active_loans)}</div>
          <div class="kpi-sub">Toplam ${formatNumberTr(s.total_loans)} ödünç işlemi</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Gecikmiş Kitap</div>
          <div class="kpi-value ${s.overdue_loans > 0 ? 'text-danger' : 'text-success'}">${formatNumberTr(s.overdue_loans)}</div>
          <div class="kpi-sub">${s.overdue_loans > 0 ? 'Takip edilmesi gerekiyor' : 'Geciken kitap yok'}</div>
        </div>
      </div>

      <div class="two-col-grid" style="margin-bottom:20px;">
        <section class="card">
          <div class="card-header"><h2 class="card-title">En Çok Ödünç Alınan Kitaplar</h2></div>
          ${
            data.top_books.length
              ? `
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Kitap</th>
                      <th>Raf / Bölüm</th>
                      <th style="text-align:right;">Ödünç</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${data.top_books
                      .map(
                        (b) => `
                        <tr>
                          <td>
                            <div class="book-title-cell">${esc(b.book_name)}</div>
                            <div class="book-sub-cell">${esc(b.author || '—')}</div>
                          </td>
                          <td><span class="shelf-tag">${esc(b.section_word)} / ${esc(b.shelf_number)}</span></td>
                          <td style="text-align:right;"><span class="badge badge-accent">${b.loan_count}</span></td>
                        </tr>
                      `
                      )
                      .join('')}
                  </tbody>
                </table>
              `
              : '<p class="text-muted">Henüz ödünç verisi bulunmuyor.</p>'
          }
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">En Çok Okuyan Üyeler</h2></div>
          ${
            data.top_readers.length
              ? `
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Okuyucu</th>
                      <th>Sınıf</th>
                      <th style="text-align:right;">Kitap</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${data.top_readers
                      .map(
                        (u) => `
                        <tr>
                          <td>
                            <div class="book-title-cell">${esc(u.first_name)} ${esc(u.last_name)}</div>
                            <div class="book-sub-cell mono">${esc(u.school_number)}</div>
                          </td>
                          <td><span class="badge badge-neutral">${esc(u.class_name || u.user_type)}</span></td>
                          <td style="text-align:right;"><span class="badge badge-success">${u.loan_count}</span></td>
                        </tr>
                      `
                      )
                      .join('')}
                  </tbody>
                </table>
              `
              : '<p class="text-muted">Henüz okuyucu verisi bulunmuyor.</p>'
          }
        </section>
      </div>

      <div class="two-col-grid">
        <section class="card">
          <div class="card-header"><h2 class="card-title">Kategorilere Göre Koleksiyon</h2></div>
          <div class="bar-list">
            ${data.by_category
              .map(
                (c) => `
                <div class="bar-row">
                  <div class="bar-row-head">
                    <strong>${esc(c.label)}</strong>
                    <span class="text-secondary">${formatNumberTr(c.copies)} adet (${formatNumberTr(c.titles)} eser)</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" style="width:${Math.max(4, Math.round((c.copies / maxCat) * 100))}%"></div>
                  </div>
                </div>
              `
              )
              .join('')}
          </div>
        </section>

        <section class="card">
          <div class="card-header"><h2 class="card-title">Bölüm Kelimelerine Göre Dağılım</h2></div>
          <div class="bar-list">
            ${data.by_section
              .map(
                (sec) => `
                <div class="bar-row">
                  <div class="bar-row-head">
                    <strong>${esc(sec.label)}</strong>
                    <span class="text-secondary">${formatNumberTr(sec.copies)} adet (${formatNumberTr(sec.titles)} eser)</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" style="background:var(--shelf-color); width:${Math.max(4, Math.round((sec.copies / maxSec) * 100))}%"></div>
                  </div>
                </div>
              `
              )
              .join('')}
          </div>
        </section>
      </div>
    `;
  } catch (err) {
    content.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}
