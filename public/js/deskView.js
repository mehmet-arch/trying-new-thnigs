import { apiRequest } from './api.js';
import { debounce, esc, formatDateTr, ICONS, showToast } from './utils.js';

export function renderDeskView(container, ctx) {
  let selectedUser = null;
  let selectedBook = null;
  let lastReturnedPlacement = null;

  container.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Ödünç &amp; İade Masası</h1>
        <p>Barkod okutarak, ISBN veya okul numarası yazarak saniyeler içinde işlem yapın.</p>
      </div>
      <div class="header-actions">
        <span class="badge badge-accent">Öğrenci süresi: ${ctx.settings.student_loan_days} gün</span>
        <span class="badge badge-neutral">Öğretmen süresi: ${ctx.settings.teacher_loan_days} gün</span>
      </div>
    </div>

    <div id="desk-placement-area"></div>

    <div class="desk-grid">
      <!-- ÖDÜNÇ VER -->
      <section class="desk-card" aria-label="Kitap Ödünç Ver">
        <div class="desk-card-head">
          <div class="desk-icon loan">${ICONS.arrowOut}</div>
          <div>
            <h2>Kitap Ödünç Ver</h2>
            <p>Önce kullanıcıyı, sonra ödünç verilecek kitabı seçin.</p>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="desk-user-input">1. Kullanıcı (Okul No veya Ad Soyad)</label>
          <div class="lookup-dropdown-wrap">
            <input type="text" id="desk-user-input" class="form-control"
              placeholder="Örn: 1001 veya Zeynep Yılmaz..." autocomplete="off" />
            <div id="desk-user-results" class="lookup-results" style="display:none;"></div>
          </div>
          <div id="desk-user-selected"></div>
        </div>

        <div class="form-group">
          <label class="form-label" for="desk-book-input">2. Kitap (Barkod, ISBN veya Kitap Adı)</label>
          <div class="lookup-dropdown-wrap">
            <input type="text" id="desk-book-input" class="form-control"
              placeholder="Barkod okutun, ISBN veya kitap adı yazın..." autocomplete="off" />
            <div id="desk-book-results" class="lookup-results" style="display:none;"></div>
          </div>
          <div id="desk-book-selected"></div>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="desk-loan-days">Ödünç Süresi (Gün)</label>
            <input type="number" id="desk-loan-days" class="form-control" min="1" max="365"
              value="${ctx.settings.student_loan_days}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="desk-loan-notes">Not (İsteğe bağlı)</label>
            <input type="text" id="desk-loan-notes" class="form-control" placeholder="Örn: Ciltli baskı..." />
          </div>
        </div>

        <button type="button" id="btn-create-loan" class="btn btn-primary btn-lg" disabled>
          ${ICONS.arrowOut}
          <span>Ödünç Ver</span>
        </button>
      </section>

      <!-- İADE AL -->
      <section class="desk-card" aria-label="Kitap İade Al">
        <div class="desk-card-head">
          <div class="desk-icon return">${ICONS.arrowIn}</div>
          <div>
            <h2>Kitap İade Al</h2>
            <p>İade edildiğinde kitabın raf ve bölüm bilgisi ekranda görünür.</p>
          </div>
        </div>

        <div class="form-group">
          <label class="form-label" for="desk-return-input">İade Edilecek Kitabı veya Kullanıcıyı Bulun</label>
          <input type="text" id="desk-return-input" class="form-control"
            placeholder="Barkod okutun, ISBN, okul no veya isim yazın..." autocomplete="off" />
          <span class="form-help">Kitap iade alındığında, ödünç verildiği andaki Raf Numarası ve Bölüm Kelimesi otomatik hatırlatılır.</span>
        </div>

        <div id="desk-return-matches" class="return-match-list">
          <div class="empty-state" style="padding:26px 12px;">
            <p class="text-muted" style="margin:0;">İade almak için yukarıya barkod/ISBN/okul no yazın veya aşağıdaki listeden seçin.</p>
          </div>
        </div>
      </section>
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Aktif Ödünçler &amp; Geciken Kitaplar</h2>
          <p class="text-secondary" style="margin:2px 0 0; font-size:13px;">Son teslim tarihine göre sıralı aktif ödünç listesi</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-goto-all-loans">Tüm Geçmişi Gör</button>
      </div>
      <div id="desk-active-loans-wrap">
        <div class="empty-state"><div class="spinner"></div></div>
      </div>
    </section>
  `;

  const userInput = document.getElementById('desk-user-input');
  const userResults = document.getElementById('desk-user-results');
  const userSelectedEl = document.getElementById('desk-user-selected');

  const bookInput = document.getElementById('desk-book-input');
  const bookResults = document.getElementById('desk-book-results');
  const bookSelectedEl = document.getElementById('desk-book-selected');

  const loanDaysInput = document.getElementById('desk-loan-days');
  const loanNotesInput = document.getElementById('desk-loan-notes');
  const createLoanBtn = document.getElementById('btn-create-loan');

  const returnInput = document.getElementById('desk-return-input');
  const returnMatches = document.getElementById('desk-return-matches');
  const placementArea = document.getElementById('desk-placement-area');
  const activeLoansWrap = document.getElementById('desk-active-loans-wrap');

  document.getElementById('btn-goto-all-loans')?.addEventListener('click', () => ctx.navigate('loans'));

  function updateLoanButtonState() {
    createLoanBtn.disabled = !(selectedUser && selectedBook && selectedBook.available_quantity > 0);
  }

  function renderSelectedUser() {
    if (!selectedUser) {
      userSelectedEl.innerHTML = '';
      updateLoanButtonState();
      return;
    }
    const maxBooks =
      selectedUser.user_type === 'Öğretmen'
        ? ctx.settings.teacher_max_books
        : ctx.settings.student_max_books;
    const defaultDays =
      selectedUser.user_type === 'Öğretmen'
        ? ctx.settings.teacher_loan_days
        : ctx.settings.student_loan_days;
    loanDaysInput.value = defaultDays;

    userSelectedEl.innerHTML = `
      <div class="selected-preview valid" style="margin-top:8px;">
        <div>
          <strong>${esc(selectedUser.first_name)} ${esc(selectedUser.last_name)}</strong>
          <span class="mono text-secondary" style="margin-left:6px;">#${esc(selectedUser.school_number)}</span>
          <div class="book-sub-cell">
            ${esc(selectedUser.class_name || '—')} • ${esc(selectedUser.user_type)} • Aktif kitap: <strong>${selectedUser.active_loans ?? 0} / ${maxBooks}</strong>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-user">Değiştir</button>
      </div>
    `;
    document.getElementById('btn-clear-user')?.addEventListener('click', () => {
      selectedUser = null;
      userInput.value = '';
      renderSelectedUser();
      userInput.focus();
    });
    updateLoanButtonState();
  }

  function renderSelectedBook() {
    if (!selectedBook) {
      bookSelectedEl.innerHTML = '';
      updateLoanButtonState();
      return;
    }
    const available = Number(selectedBook.available_quantity || 0);
    bookSelectedEl.innerHTML = `
      <div class="selected-preview ${available > 0 ? 'valid' : ''}" style="margin-top:8px;">
        <div>
          <strong>${esc(selectedBook.book_name)}</strong>
          <div class="book-sub-cell">
            ${esc(selectedBook.author || 'Yazar belirtilmemiş')} • <span class="mono">${esc(selectedBook.isbn)}</span>
          </div>
          <div style="margin-top:6px; display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
            <span class="shelf-tag">${esc(selectedBook.section_word)} <span class="shelf-sep">/</span> ${esc(selectedBook.shelf_number)}</span>
            <span class="badge ${available > 0 ? 'badge-success' : 'badge-danger'}">
              Müsait: ${available} / ${selectedBook.quantity}
            </span>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-book">Değiştir</button>
      </div>
    `;
    document.getElementById('btn-clear-book')?.addEventListener('click', () => {
      selectedBook = null;
      bookInput.value = '';
      renderSelectedBook();
      bookInput.focus();
    });
    updateLoanButtonState();
  }

  function renderPlacementBanner() {
    if (!lastReturnedPlacement) {
      placementArea.innerHTML = '';
      return;
    }
    const { placement, loan } = lastReturnedPlacement;
    placementArea.innerHTML = `
      <div class="shelf-placement-banner" id="shelf-placement-banner">
        <div class="shelf-placement-top">
          <div class="shelf-placement-title">
            ${ICONS.bookmark}
            <span>İADE ALINDI — KİTABI AŞAĞIDAKİ RAFA YERLEŞTİRİN</span>
          </div>
          <button type="button" class="btn btn-warm btn-sm" id="btn-dismiss-placement">Rafa Yerleştirdim (Kapat)</button>
        </div>
        <div style="font-size:15px; margin-bottom:10px;">
          <strong>${esc(placement.book_name)}</strong>
          <span class="text-secondary"> — İade eden: ${esc(loan.first_name)} ${esc(loan.last_name)} (${esc(loan.school_number)})</span>
          ${
            loan.was_overdue
              ? `<span class="badge badge-danger" style="margin-left:8px;">${loan.overdue_days} gün gecikmeli</span>`
              : `<span class="badge badge-success" style="margin-left:8px;">Zamanında iade</span>`
          }
        </div>
        <div class="shelf-placement-boxes">
          <div class="shelf-box">
            <div class="shelf-box-label">Bölüm Kelimesi</div>
            <div class="shelf-box-value">${esc(placement.section_word || 'Belirtilmemiş')}</div>
          </div>
          <div class="shelf-box">
            <div class="shelf-box-label">Raf Numarası</div>
            <div class="shelf-box-value">${esc(placement.shelf_number || 'Belirtilmemiş')}</div>
          </div>
        </div>
      </div>
    `;
    document.getElementById('btn-dismiss-placement')?.addEventListener('click', () => {
      lastReturnedPlacement = null;
      renderPlacementBanner();
    });
  }

  // User live search
  const searchUsers = debounce(async (val) => {
    const q = val.trim();
    if (!q) {
      userResults.style.display = 'none';
      return;
    }
    try {
      const data = await apiRequest(`/api/users?q=${encodeURIComponent(q)}&limit=8`);
      if (!data.users.length) {
        userResults.innerHTML = `<div class="lookup-item"><span class="text-muted">Kullanıcı bulunamadı</span></div>`;
      } else {
        userResults.innerHTML = data.users
          .map(
            (u) => `
            <button type="button" class="lookup-item" data-school="${esc(u.school_number)}">
              <div>
                <strong>${esc(u.first_name)} ${esc(u.last_name)}</strong>
                <div class="book-sub-cell">${esc(u.class_name || '—')} • ${esc(u.user_type)}</div>
              </div>
              <span class="mono badge badge-neutral">${esc(u.school_number)}</span>
            </button>
          `
          )
          .join('');
        userResults.querySelectorAll('.lookup-item[data-school]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const found = data.users.find((u) => u.school_number === btn.dataset.school);
            if (found) {
              selectedUser = found;
              userInput.value = `${found.school_number} — ${found.first_name} ${found.last_name}`;
              userResults.style.display = 'none';
              renderSelectedUser();
              bookInput.focus();
            }
          });
        });
      }
      userResults.style.display = 'block';
    } catch {
      userResults.style.display = 'none';
    }
  }, 180);

  userInput.addEventListener('input', (e) => searchUsers(e.target.value));
  userInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = userInput.value.trim();
      if (!val) return;
      try {
        const res = await apiRequest(`/api/users/lookup/${encodeURIComponent(val)}`);
        selectedUser = { ...res.user, active_loans: res.active_loans.length };
        userResults.style.display = 'none';
        renderSelectedUser();
        bookInput.focus();
      } catch {
        // Fallback to first search result if available
        const firstBtn = userResults.querySelector('.lookup-item[data-school]');
        if (firstBtn) firstBtn.click();
      }
    }
  });

  // Book live search & USB barcode scanner Enter handler
  const searchBooks = debounce(async (val) => {
    const q = val.trim();
    if (!q) {
      bookResults.style.display = 'none';
      return;
    }
    try {
      const data = await apiRequest(`/api/books?q=${encodeURIComponent(q)}&limit=8`);
      if (!data.books.length) {
        bookResults.innerHTML = `<div class="lookup-item"><span class="text-muted">Kitap bulunamadı</span></div>`;
      } else {
        bookResults.innerHTML = data.books
          .map(
            (b) => `
            <button type="button" class="lookup-item" data-isbn="${esc(b.isbn)}">
              <div>
                <strong>${esc(b.book_name)}</strong>
                <div class="book-sub-cell">${esc(b.author || '—')} • <span class="mono">${esc(b.isbn)}</span></div>
              </div>
              <div style="text-align:right;">
                <span class="badge ${b.available_quantity > 0 ? 'badge-success' : 'badge-danger'}">
                  ${b.available_quantity}/${b.quantity}
                </span>
                <div class="book-sub-cell">${esc(b.shelf_number)}</div>
              </div>
            </button>
          `
          )
          .join('');
        bookResults.querySelectorAll('.lookup-item[data-isbn]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const found = data.books.find((b) => b.isbn === btn.dataset.isbn);
            if (found) {
              selectedBook = found;
              bookInput.value = `${found.book_name} (${found.isbn})`;
              bookResults.style.display = 'none';
              renderSelectedBook();
            }
          });
        });
      }
      bookResults.style.display = 'block';
    } catch {
      bookResults.style.display = 'none';
    }
  }, 180);

  bookInput.addEventListener('input', (e) => searchBooks(e.target.value));
  bookInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = bookInput.value.trim();
      if (!val) return;
      try {
        const res = await apiRequest(`/api/books/lookup/${encodeURIComponent(val)}`);
        selectedBook = res.book;
        bookResults.style.display = 'none';
        renderSelectedBook();
      } catch {
        const firstBtn = bookResults.querySelector('.lookup-item[data-isbn]');
        if (firstBtn) firstBtn.click();
      }
    }
  });

  // Hide dropdowns when clicking outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.lookup-dropdown-wrap')) {
      userResults.style.display = 'none';
      bookResults.style.display = 'none';
    }
  });

  // Submit Loan
  createLoanBtn.addEventListener('click', async () => {
    if (!selectedUser || !selectedBook) return;
    createLoanBtn.disabled = true;
    try {
      const res = await apiRequest('/api/loans', {
        method: 'POST',
        body: {
          school_number: selectedUser.school_number,
          isbn: selectedBook.isbn,
          loan_days: parseInt(loanDaysInput.value, 10) || undefined,
          notes: loanNotesInput.value.trim(),
        },
      });
      showToast(
        `"${res.loan.book_name}" ödünç verildi (Son teslim: ${formatDateTr(res.loan.due_date)}).`,
        'success'
      );
      selectedUser.active_loans = (selectedUser.active_loans || 0) + 1;
      selectedBook = null;
      bookInput.value = '';
      loanNotesInput.value = '';
      renderSelectedUser();
      renderSelectedBook();
      loadActiveLoans();
      ctx.refreshOverdueBadge();
    } catch (err) {
      showToast(err.message, 'error', 4800);
      updateLoanButtonState();
    }
  });

  // Perform Return Helper
  async function performReturn(loanId) {
    try {
      const res = await apiRequest(`/api/loans/${loanId}/return`, { method: 'POST' });
      lastReturnedPlacement = res;
      renderPlacementBanner();
      showToast(
        `İade alındı! Rafa koyun: ${res.placement.section_word} / ${res.placement.shelf_number}`,
        'success',
        5000
      );
      returnInput.value = '';
      returnMatches.innerHTML = `<div class="empty-state" style="padding:20px 12px;"><p class="text-muted" style="margin:0;">Yeni bir iade için barkod/ISBN/okul no yazın.</p></div>`;
      loadActiveLoans();
      ctx.refreshOverdueBadge();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // Return search
  const searchReturnLoans = debounce(async (val) => {
    const q = val.trim();
    if (!q) {
      returnMatches.innerHTML = `<div class="empty-state" style="padding:26px 12px;"><p class="text-muted" style="margin:0;">İade almak için yukarıya barkod/ISBN/okul no yazın veya aşağıdaki listeden seçin.</p></div>`;
      return;
    }
    try {
      const data = await apiRequest(`/api/loans/lookup-active?q=${encodeURIComponent(q)}`);
      if (!data.loans.length) {
        returnMatches.innerHTML = `<div class="empty-state" style="padding:22px 12px;"><p class="text-muted" style="margin:0;">Eşleşen aktif ödünç kaydı bulunamadı.</p></div>`;
        return;
      }
      returnMatches.innerHTML = data.loans
        .map(
          (l) => `
          <div class="return-match-item">
            <div>
              <strong>${esc(l.book_name)}</strong>
              <div class="book-sub-cell">
                ${esc(l.first_name)} ${esc(l.last_name)} (${esc(l.school_number)} • ${esc(l.class_name || '—')})
              </div>
              <div style="margin-top:6px; display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
                <span class="shelf-tag">${esc(l.section_word)} <span class="shelf-sep">/</span> ${esc(l.shelf_number)}</span>
                ${
                  l.is_overdue
                    ? `<span class="badge badge-danger">${l.overdue_days} gün gecikmiş</span>`
                    : `<span class="badge badge-neutral">Teslim: ${formatDateTr(l.due_date)}</span>`
                }
              </div>
            </div>
            <button type="button" class="btn btn-warm btn-sm" data-return-id="${l.id}">İade Al</button>
          </div>
        `
        )
        .join('');

      returnMatches.querySelectorAll('[data-return-id]').forEach((btn) => {
        btn.addEventListener('click', () => performReturn(btn.dataset.returnId));
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }, 180);

  returnInput.addEventListener('input', (e) => searchReturnLoans(e.target.value));
  returnInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const firstBtn = returnMatches.querySelector('[data-return-id]');
      if (firstBtn) firstBtn.click();
    }
  });

  // Bottom Active Loans Table
  async function loadActiveLoans() {
    try {
      const data = await apiRequest('/api/loans?status=active&limit=15');
      if (!data.loans.length) {
        activeLoansWrap.innerHTML = `
          <div class="empty-state">
            <h3>Şu anda ödünçte kitap yok</h3>
            <p>Yukarıdaki formdan yeni ödünç kaydı oluşturabilirsiniz.</p>
          </div>
        `;
        return;
      }
      activeLoansWrap.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Kullanıcı</th>
                <th>Kitap</th>
                <th>Kayıtlı Raf / Bölüm</th>
                <th>Ödünç / Teslim</th>
                <th>Durum</th>
                <th style="text-align:right;">İşlem</th>
              </tr>
            </thead>
            <tbody>
              ${data.loans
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
                      <span class="shelf-tag">${esc(l.section_word)} <span class="shelf-sep">/</span> ${esc(l.shelf_number)}</span>
                    </td>
                    <td>
                      <div>${formatDateTr(l.loan_date)}</div>
                      <div class="book-sub-cell">Son: <strong>${formatDateTr(l.due_date)}</strong></div>
                    </td>
                    <td>
                      ${
                        l.is_overdue
                          ? `<span class="badge badge-danger">${l.overdue_days} gün gecikmiş</span>`
                          : `<span class="badge badge-accent">${l.days_remaining} gün kaldı</span>`
                      }
                    </td>
                    <td>
                      <div class="table-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-extend-id="${l.id}">+${ctx.settings.extension_days}g</button>
                        <button type="button" class="btn btn-warm btn-sm" data-desk-return="${l.id}">İade Al</button>
                      </div>
                    </td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;

      activeLoansWrap.querySelectorAll('[data-desk-return]').forEach((btn) => {
        btn.addEventListener('click', () => performReturn(btn.dataset.deskReturn));
      });
      activeLoansWrap.querySelectorAll('[data-extend-id]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await apiRequest(`/api/loans/${btn.dataset.extendId}/extend`, {
              method: 'POST',
            });
            showToast(`Süre uzatıldı. Yeni teslim tarihi: ${formatDateTr(res.due_date)}`);
            loadActiveLoans();
            ctx.refreshOverdueBadge();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    } catch (err) {
      activeLoansWrap.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
    }
  }

  loadActiveLoans();
}
