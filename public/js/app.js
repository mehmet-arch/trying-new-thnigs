import { apiRequest } from './api.js';
import { renderBooksView } from './booksView.js';
import { renderDeskView } from './deskView.js';
import { renderLoansView } from './loansView.js';
import { renderSettingsView } from './settingsView.js';
import { renderStatsView } from './statsView.js';
import { renderUsersView } from './usersView.js';
import { esc, ICONS, showToast } from './utils.js';

const STUDENT_USERNAME = 'Nöbetçi_öğrenci';

const appState = {
  account: null,
  settings: null,
  libraryName: 'Anadolu Lisesi Kütüphanesi',
  currentRoute: 'desk',
  overdueCount: 0,
};

async function boot() {
  try {
    const me = await apiRequest('/api/auth/me');
    if (me.authenticated) {
      appState.account = me.account;
      appState.settings = me.settings;
      appState.libraryName = me.settings.library_name;
      renderShell();
      refreshOverdueBadge();
    } else {
      appState.libraryName = me.library_name || appState.libraryName;
      renderLoginScreen();
    }
  } catch (err) {
    document.getElementById('app').innerHTML = `
      <div class="boot-loader">
        <h2>Bağlantı Hatası</h2>
        <p>${esc(err.message)}</p>
        <button class="btn btn-primary" onclick="location.reload()">Yeniden Dene</button>
      </div>
    `;
  }
}

function renderLoginScreen() {
  let loginMode = 'student'; // 'student' | 'teacher'
  document.title = `Giriş — ${appState.libraryName}`;

  const root = document.getElementById('app');
  root.innerHTML = `
    <div class="login-page">
      <section class="login-brand-panel">
        <div class="brand-mark">
          <div class="brand-mark-icon">${ICONS.book}</div>
          <span>${esc(appState.libraryName)}</span>
        </div>

        <div class="login-hero">
          <h1>Okul Kütüphanesi<br/>Yönetim Sistemi</h1>
          <p>
            4.000+ kitaplık lise koleksiyonu için tasarlanmış, nöbetçi öğrencilerin kolayca kullanabileceği
            hızlı ödünç-iade ve katalog yönetim uygulaması.
          </p>
          <ul class="login-highlights">
            <li><span class="dot"></span><span>ISBN ile otomatik kitap bilgisi doldurma &amp; barkod desteği</span></li>
            <li><span class="dot"></span><span>İade anında kitabın raf numarası ve bölüm kelimesini anında hatırlatma</span></li>
            <li><span class="dot"></span><span>Excel, e-Okul, CSV ve hızlı yapıştırma ile toplu veri aktarımı</span></li>
            <li><span class="dot"></span><span>Öğretmen ve Nöbetçi Öğrenci rol bazlı güvenlik</span></li>
          </ul>
        </div>

        <div style="font-size:12.5px; color:var(--ink-on-dark-muted);">
          Türkçe Lise Kütüphanesi Sistemi • SQLite Yerel Veritabanı
        </div>
      </section>

      <section class="login-form-panel">
        <div class="login-card">
          <h2>Sisteme Giriş Yap</h2>
          <p class="subtitle">Giriş yapacağınız hesap türünü seçin.</p>

          <div class="role-switcher" role="tablist">
            <button type="button" class="role-switch-btn active" id="mode-student-btn" role="tab" aria-selected="true">
              Nöbetçi Öğrenci
            </button>
            <button type="button" class="role-switch-btn" id="mode-teacher-btn" role="tab" aria-selected="false">
              Öğretmen / Yönetici
            </button>
          </div>

          <form id="login-form">
            <div class="form-group" style="margin-bottom:14px;">
              <label class="form-label" for="login-username">Kullanıcı Adı</label>
              <input type="text" id="login-username" class="form-control mono" required
                value="${STUDENT_USERNAME}" readonly />
            </div>

            <div class="form-group" style="margin-bottom:18px;">
              <label class="form-label" for="login-password">Şifre</label>
              <input type="password" id="login-password" class="form-control" required
                placeholder="Şifrenizi girin..." autocomplete="current-password" />
            </div>

            <div id="login-error" class="alert-box alert-danger" style="display:none;"></div>

            <button type="submit" id="login-submit-btn" class="btn btn-primary btn-lg" style="width:100%;">
              Giriş Yap
            </button>
          </form>

          <div class="login-hint-box" id="login-hint">
            <strong>Nöbetçi Öğrenci Hesabı:</strong> Ödünç verme, iade alma ve katalog arama işlemleri için kullanılır. Ayarlar ve silme işlemleri yalnızca öğretmen hesabına açıktır.
          </div>
        </div>
      </section>
    </div>
  `;

  const studentBtn = document.getElementById('mode-student-btn');
  const teacherBtn = document.getElementById('mode-teacher-btn');
  const userInput = document.getElementById('login-username');
  const passInput = document.getElementById('login-password');
  const errorBox = document.getElementById('login-error');
  const hintBox = document.getElementById('login-hint');

  const setMode = (mode) => {
    loginMode = mode;
    studentBtn.classList.toggle('active', mode === 'student');
    teacherBtn.classList.toggle('active', mode === 'teacher');
    studentBtn.setAttribute('aria-selected', String(mode === 'student'));
    teacherBtn.setAttribute('aria-selected', String(mode === 'teacher'));
    errorBox.style.display = 'none';

    if (mode === 'student') {
      userInput.value = STUDENT_USERNAME;
      userInput.readOnly = true;
      hintBox.innerHTML =
        '<strong>Nöbetçi Öğrenci Hesabı:</strong> Ödünç verme, iade alma ve katalog arama işlemleri için kullanılır. Şifre öğretmenler tarafından Ayarlar ekranından değiştirilebilir.';
      passInput.focus();
    } else {
      userInput.value = '';
      userInput.readOnly = false;
      userInput.placeholder = 'Öğretmen kullanıcı adınız...';
      hintBox.innerHTML =
        '<strong>Öğretmen Hesabı:</strong> Her öğretmen kendi kullanıcı adı ve şifresiyle giriş yapar. Katalog yönetimi, toplu Excel aktarımı, özelleştirme ve hesap ayarlarına tam erişim sağlar.';
      userInput.focus();
    }
  };

  studentBtn.addEventListener('click', () => setMode('student'));
  teacherBtn.addEventListener('click', () => setMode('teacher'));
  passInput.focus();

  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.style.display = 'none';
    const submitBtn = document.getElementById('login-submit-btn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Giriş yapılıyor...';

    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: {
          username: userInput.value.trim(),
          password: passInput.value,
        },
      });
      appState.account = res.account;
      appState.settings = res.settings;
      appState.libraryName = res.settings.library_name;
      appState.currentRoute = 'desk';
      renderShell();
      refreshOverdueBadge();
      showToast(`Hoş geldiniz, ${res.account.display_name}!`);
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.style.display = 'block';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Giriş Yap';
    }
  });
}

async function refreshOverdueBadge() {
  try {
    const stats = await apiRequest('/api/settings/stats');
    appState.overdueCount = stats.summary?.overdue_loans || 0;
    const badge = document.getElementById('nav-overdue-badge');
    if (badge) {
      if (appState.overdueCount > 0) {
        badge.textContent = String(appState.overdueCount);
        badge.style.display = '';
      } else {
        badge.style.display = 'none';
      }
    }
  } catch {
    // ignore transient stats error
  }
}

function renderShell() {
  const isTeacher = appState.account.role === 'teacher';
  document.title = appState.settings.library_name || 'Lise Kütüphanesi';

  const initials = (appState.account.display_name || appState.account.username)
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toLocaleUpperCase('tr-TR') || '')
    .join('');

  const root = document.getElementById('app');
  root.innerHTML = `
    <div class="app-shell">
      <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
      <aside class="sidebar" id="app-sidebar">
        <div class="sidebar-header">
          <h2 class="sidebar-title" id="sidebar-lib-name">${esc(appState.settings.library_name)}</h2>
          <div class="sidebar-subtitle">Kütüphane Yönetim Sistemi</div>
        </div>

        <nav class="sidebar-nav" aria-label="Ana menü">
          <div class="nav-section-label">Günlük İşlemler</div>
          <button type="button" class="nav-item" data-route="desk">
            ${ICONS.desk}
            <span>Ödünç / İade Masası</span>
          </button>
          <button type="button" class="nav-item" data-route="loans">
            ${ICONS.clock}
            <span>Ödünç Kayıtları</span>
            <span class="nav-badge" id="nav-overdue-badge" style="display:none;">0</span>
          </button>

          <div class="nav-section-label">Veritabanı</div>
          <button type="button" class="nav-item" data-route="books">
            ${ICONS.book}
            <span>Kitaplar Kataloğu</span>
          </button>
          <button type="button" class="nav-item" data-route="users">
            ${ICONS.users}
            <span>Kullanıcılar</span>
          </button>

          <div class="nav-section-label">Yönetim</div>
          <button type="button" class="nav-item" data-route="stats">
            ${ICONS.chart}
            <span>İstatistikler</span>
          </button>
          ${
            isTeacher
              ? `
              <button type="button" class="nav-item" data-route="settings">
                ${ICONS.settings}
                <span>Ayarlar &amp; Özelleştirme</span>
              </button>
            `
              : ''
          }
        </nav>

        <div class="sidebar-footer">
          <div class="account-pill">
            <div class="account-avatar">${esc(initials || 'K')}</div>
            <div class="account-info">
              <div class="account-name">${esc(appState.account.display_name)}</div>
              <div class="account-role">${isTeacher ? 'Öğretmen / Yönetici' : esc(appState.account.username)}</div>
            </div>
          </div>
          <button type="button" class="btn-logout" id="btn-logout">
            ${ICONS.logout}
            <span>Çıkış Yap</span>
          </button>
        </div>
      </aside>

      <div class="main-area">
        <header class="mobile-topbar">
          <button type="button" class="mobile-menu-btn" id="mobile-menu-btn">☰ Menü</button>
          <strong style="font-family:var(--font-serif);">${esc(appState.settings.library_name)}</strong>
          <span style="font-size:12px;">${isTeacher ? 'Öğretmen' : 'Nöbetçi'}</span>
        </header>
        <div id="desktop-update-banner" style="display:none;"></div>
        <main class="page-container" id="page-root"></main>
      </div>
    </div>
  `;

  renderDesktopUpdateBanner(appState.updateState);

  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const toggleMobileMenu = (open) => {
    sidebar.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
  };

  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => toggleMobileMenu(true));
  backdrop?.addEventListener('click', () => toggleMobileMenu(false));

  document.querySelectorAll('.nav-item[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleMobileMenu(false);
      navigate(btn.dataset.route);
    });
  });

  document.getElementById('btn-logout')?.addEventListener('click', async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // proceed to login screen anyway
    }
    appState.account = null;
    appState.settings = null;
    renderLoginScreen();
    showToast('Oturum kapatıldı.');
  });

  navigate(appState.currentRoute);
}

function navigate(route) {
  appState.currentRoute = route;
  document.querySelectorAll('.nav-item[data-route]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.route === route);
  });

  const pageRoot = document.getElementById('page-root');
  if (!pageRoot) return;

  const ctx = {
    account: appState.account,
    settings: appState.settings,
    navigate,
    refreshOverdueBadge,
    updateSettings(newSettings) {
      appState.settings = newSettings;
      appState.libraryName = newSettings.library_name;
      const titleEl = document.getElementById('sidebar-lib-name');
      if (titleEl) titleEl.textContent = newSettings.library_name;
      document.title = newSettings.library_name;
    },
  };

  if (route === 'desk') renderDeskView(pageRoot, ctx);
  else if (route === 'books') renderBooksView(pageRoot, ctx);
  else if (route === 'users') renderUsersView(pageRoot, ctx);
  else if (route === 'loans') renderLoansView(pageRoot, ctx);
  else if (route === 'stats') renderStatsView(pageRoot, ctx);
  else if (route === 'settings') renderSettingsView(pageRoot, ctx);
  else renderDeskView(pageRoot, ctx);
}

function renderDesktopUpdateBanner(state) {
  const bar = document.getElementById('desktop-update-banner');
  if (!bar || !state || !window.kutuphaneDesktop?.isDesktop) return;

  if (state.status === 'available') {
    bar.style.display = 'flex';
    bar.style.cssText =
      'display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:10px 24px; background:var(--accent-soft); border-bottom:1px solid #c2dfd0; font-size:13.5px;';
    bar.innerHTML = `
      <div>
        <strong>Yeni sürüm mevcut (v${esc(state.availableVersion)})!</strong>
        <span class="text-secondary"> Veritabanınız ve kitap kayıtlarınız korunur.</span>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-banner-dl-update">Güncellemeyi İndir</button>
    `;
    document.getElementById('btn-banner-dl-update')?.addEventListener('click', () => {
      window.kutuphaneDesktop.downloadUpdate();
    });
  } else if (state.status === 'downloading') {
    bar.style.display = 'flex';
    bar.style.cssText =
      'display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 24px; background:var(--accent-soft); border-bottom:1px solid #c2dfd0; font-size:13.5px;';
    bar.innerHTML = `
      <div><strong>Güncelleme indiriliyor...</strong> %${Number(state.percent || 0)}</div>
      <div style="width:180px; height:8px; background:#d5e7de; border-radius:99px; overflow:hidden;">
        <div style="width:${Number(state.percent || 0)}%; height:100%; background:var(--accent);"></div>
      </div>
    `;
  } else if (state.status === 'downloaded') {
    bar.style.display = 'flex';
    bar.style.cssText =
      'display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; padding:10px 24px; background:var(--shelf-bg); border-bottom:1px solid var(--shelf-border); font-size:13.5px;';
    bar.innerHTML = `
      <div><strong>Yeni sürüm (v${esc(state.availableVersion)}) kurulum için hazır!</strong></div>
      <button type="button" class="btn btn-warm btn-sm" id="btn-banner-install-update">Yeniden Başlat ve Güncelle</button>
    `;
    document.getElementById('btn-banner-install-update')?.addEventListener('click', () => {
      window.kutuphaneDesktop.installUpdate();
    });
  } else {
    bar.style.display = 'none';
  }
}

if (window.kutuphaneDesktop?.isDesktop) {
  window.kutuphaneDesktop.onUpdateStatus((state) => {
    appState.updateState = state;
    renderDesktopUpdateBanner(state);
    window.dispatchEvent(new CustomEvent('kutuphane-update-status', { detail: state }));
  });
}

boot();
