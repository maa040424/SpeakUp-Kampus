/* ============================================
   SpeakUp-Kampus — Admin Panel Logic
   Handles: authentication, dashboard, report management
   ============================================ */

(function () {
  'use strict';

  // ==========================================
  // SUPABASE CONFIG (same as script.js)
  // ==========================================
  const SUPABASE_URL = 'https://wrrvlcdpqlffimsovzeu.supabase.co';
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndycnZsY2RwcWxmZmltc292emV1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE5MjY5NTEsImV4cCI6MjA5NzUwMjk1MX0._eAldUlBFOqCc3nwBeRXsaIIE0d7nHzM8hCF01mtgSs';

  let db = null;
  function getDB() {
    if (db) return db;
    if (typeof supabase !== 'undefined' && supabase.createClient) {
      db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
      return db;
    }
    return null;
  }

  // ==========================================
  // STATE
  // ==========================================
  let allReports = [];
  let filteredReports = [];
  let currentFilter = 'all';
  let currentCategoryFilter = 'all';
  let currentSearch = '';
  let currentPage = 1;
  let currentReportId = null;
  let categoryChartInstance = null;
  const PAGE_SIZE = 15;

  // ==========================================
  // INITIALIZATION
  // ==========================================
  document.addEventListener('DOMContentLoaded', async () => {
    const loginForm = document.getElementById('loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', handleLogin);
    }

    // Check existing session
    const client = getDB();
    if (!client) return;

    const { data: { session } } = await client.auth.getSession();
    if (session) {
      const isAdmin = await verifyAdmin(session.user.id);
      if (isAdmin) {
        showDashboard(session.user);
        loadReports();
      } else {
        // Not an admin — sign out
        await client.auth.signOut();
      }
    }
  });

  // ==========================================
  // AUTHENTICATION
  // ==========================================
  async function handleLogin(e) {
    e.preventDefault();

    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;
    const loginBtn = document.getElementById('loginBtn');
    const loginBtnText = document.getElementById('loginBtnText');
    const loginError = document.getElementById('loginError');
    const loginErrorText = document.getElementById('loginErrorText');

    if (!email || !password) {
      showLoginError('Mohon isi email dan password.');
      return;
    }

    // Loading state
    loginBtn.disabled = true;
    loginBtnText.innerHTML = '<div class="spinner" style="width:18px;height:18px;border:2px solid rgba(255,255,255,0.3);border-top-color:#fff;border-radius:50%;animation:spin 0.6s linear infinite;display:inline-block;"></div> Memproses...';
    loginError.classList.remove('show');

    try {
      const client = getDB();
      if (!client) throw new Error('Koneksi database gagal.');

      const { data, error } = await client.auth.signInWithPassword({
        email,
        password
      });

      if (error) {
        if (error.message.includes('Invalid login credentials')) {
          throw new Error('Email atau password salah.');
        }
        throw error;
      }

      // Verify admin role
      const isAdmin = await verifyAdmin(data.user.id);
      if (!isAdmin) {
        await client.auth.signOut();
        throw new Error('Akun Anda tidak memiliki akses admin.');
      }

      showDashboard(data.user);
      loadReports();

    } catch (err) {
      console.error('Login error:', err);
      showLoginError(err.message || 'Login gagal. Silakan coba lagi.');
    } finally {
      loginBtn.disabled = false;
      loginBtnText.textContent = 'Masuk';
    }
  }

  async function verifyAdmin(userId) {
    try {
      const client = getDB();
      const { data, error } = await client
        .from('admins')
        .select('id')
        .eq('id', userId)
        .single();

      return !error && data;
    } catch {
      return false;
    }
  }

  function showLoginError(message) {
    const loginError = document.getElementById('loginError');
    const loginErrorText = document.getElementById('loginErrorText');
    loginErrorText.textContent = message;
    loginError.classList.add('show');
  }

  function showDashboard(user) {
    document.getElementById('loginWrapper').style.display = 'none';
    document.getElementById('dashboard').classList.add('show');

    // Update user info
    const userName = document.getElementById('userName');
    const userAvatar = document.getElementById('userAvatar');
    const email = user.email || 'Admin';
    userName.textContent = email.split('@')[0];
    userAvatar.textContent = email.charAt(0).toUpperCase();
  }

  // ==========================================
  // LOGOUT
  // ==========================================
  window.handleLogout = async function () {
    try {
      const client = getDB();
      if (client) {
        await client.auth.signOut();
      }
      // Reload page to show login
      window.location.reload();
    } catch (err) {
      console.error('Logout error:', err);
      window.location.reload();
    }
  };

  // ==========================================
  // LOAD REPORTS
  // ==========================================
  window.loadReports = async function () {
    const tableLoading = document.getElementById('tableLoading');
    const emptyState = document.getElementById('emptyState');
    const reportsBody = document.getElementById('reportsBody');

    tableLoading.style.display = 'flex';
    emptyState.style.display = 'none';
    reportsBody.innerHTML = '';

    try {
      const client = getDB();
      if (!client) throw new Error('Koneksi database gagal.');

      const { data, error } = await client
        .from('laporan')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;

      allReports = data || [];
      updateStats();
      applyFilters();

    } catch (err) {
      console.error('Load error:', err);
      reportsBody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align:center;padding:2rem;color:var(--error);">
            ❌ Gagal memuat laporan: ${escapeHtml(err.message)}
          </td>
        </tr>
      `;
    } finally {
      tableLoading.style.display = 'none';
    }
  };

  // ==========================================
  // STATISTICS
  // ==========================================
  function updateStats() {
    const total = allReports.length;
    const pending = allReports.filter(r => r.status === 'pending').length;
    const review = allReports.filter(r => r.status === 'ditinjau').length;
    const done = allReports.filter(r => r.status === 'selesai').length;

    document.getElementById('statTotal').textContent = total;
    document.getElementById('statPending').textContent = pending;
    document.getElementById('statReview').textContent = review;
    document.getElementById('statDone').textContent = done;

    // Update filter tab counts
    document.getElementById('countAll').textContent = total;
    document.getElementById('countPending').textContent = pending;
    document.getElementById('countDitinjau').textContent = review;
    document.getElementById('countSelesai').textContent = done;

    renderChart();
  }

  function renderChart() {
    const ctx = document.getElementById('categoryChart');
    if (!ctx) return;

    // Count categories
    const counts = {};
    allReports.forEach(r => {
      const cat = r.kategori || 'Lainnya';
      counts[cat] = (counts[cat] || 0) + 1;
    });

    // Sort by count descending
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const labels = sorted.map(i => i[0]);
    const data = sorted.map(i => i[1]);

    if (categoryChartInstance) {
      categoryChartInstance.destroy();
    }

    categoryChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: 'Jumlah Laporan',
          data: data,
          backgroundColor: [
            'rgba(111, 66, 193, 0.7)',
            'rgba(16, 185, 129, 0.7)',
            'rgba(59, 130, 246, 0.7)',
            'rgba(245, 158, 11, 0.7)',
            'rgba(239, 68, 68, 0.7)',
            'rgba(236, 72, 153, 0.7)'
          ],
          borderColor: [
            'rgba(111, 66, 193, 1)',
            'rgba(16, 185, 129, 1)',
            'rgba(59, 130, 246, 1)',
            'rgba(245, 158, 11, 1)',
            'rgba(239, 68, 68, 1)',
            'rgba(236, 72, 153, 1)'
          ],
          borderWidth: 1,
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }
        },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { stepSize: 1, color: 'rgba(255,255,255,0.7)' },
            grid: { color: 'rgba(255,255,255,0.1)' }
          },
          x: {
            ticks: { color: 'rgba(255,255,255,0.7)' },
            grid: { display: false }
          }
        }
      }
    });
  }

  // ==========================================
  // FILTERING & SEARCH
  // ==========================================
  window.filterReports = function (filter) {
    currentFilter = filter;
    currentPage = 1;

    // Update active tab
    document.querySelectorAll('.filter-tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.filter === filter);
    });

    applyFilters();
  };

  window.handleCategoryFilter = function () {
    currentCategoryFilter = document.getElementById('categoryFilter').value;
    currentPage = 1;
    applyFilters();
  };

  window.handleSearch = function () {
    currentSearch = document.getElementById('searchInput').value.trim().toLowerCase();
    currentPage = 1;
    applyFilters();
  };

  function applyFilters() {
    filteredReports = allReports;

    // Status filter
    if (currentFilter !== 'all') {
      filteredReports = filteredReports.filter(r => r.status === currentFilter);
    }

    // Category filter
    if (currentCategoryFilter !== 'all') {
      filteredReports = filteredReports.filter(r => r.kategori === currentCategoryFilter);
    }

    // Search filter
    if (currentSearch) {
      filteredReports = filteredReports.filter(r =>
        (r.isi_laporan || '').toLowerCase().includes(currentSearch) ||
        (r.kategori || '').toLowerCase().includes(currentSearch) ||
        (r.tracking_code || '').toLowerCase().includes(currentSearch)
      );
    }

    renderTable();
  }

  // ==========================================
  // TABLE RENDERING
  // ==========================================
  function renderTable() {
    const reportsBody = document.getElementById('reportsBody');
    const emptyState = document.getElementById('emptyState');
    const pagination = document.getElementById('pagination');

    if (filteredReports.length === 0) {
      reportsBody.innerHTML = '';
      emptyState.style.display = 'block';
      pagination.style.display = 'none';
      return;
    }

    emptyState.style.display = 'none';

    // Pagination calc
    const totalPages = Math.ceil(filteredReports.length / PAGE_SIZE);
    const start = (currentPage - 1) * PAGE_SIZE;
    const end = start + PAGE_SIZE;
    const pageReports = filteredReports.slice(start, end);

    // Render rows
    reportsBody.innerHTML = pageReports.map(report => {
      const preview = escapeHtml(report.isi_laporan.substring(0, 80)) +
        (report.isi_laporan.length > 80 ? '...' : '');

      return `
        <tr onclick="openReport('${report.id}')">
          <td><code style="color:var(--primary-light);font-size:0.8rem;">${escapeHtml(report.tracking_code)}</code></td>
          <td><span class="category-tag">${escapeHtml(report.kategori)}</span></td>
          <td><span class="report-preview">${preview}</span></td>
          <td>${getStatusBadge(report.status)}</td>
          <td><span class="report-date">${formatDateShort(report.created_at)}</span></td>
        </tr>
      `;
    }).join('');

    // Pagination
    if (totalPages > 1) {
      pagination.style.display = 'flex';
      renderPagination(totalPages);
    } else {
      pagination.style.display = 'none';
    }

    // Update pagination info
    document.getElementById('paginationInfo').textContent =
      `Menampilkan ${start + 1}-${Math.min(end, filteredReports.length)} dari ${filteredReports.length} laporan`;
  }

  function renderPagination(totalPages) {
    const controls = document.getElementById('paginationControls');
    let html = '';

    // Prev button
    html += `<button class="pagination-btn" onclick="goToPage(${currentPage - 1})" ${currentPage === 1 ? 'disabled' : ''}>&laquo;</button>`;

    // Page numbers (max 5 visible)
    const startPage = Math.max(1, currentPage - 2);
    const endPage = Math.min(totalPages, startPage + 4);

    for (let i = startPage; i <= endPage; i++) {
      html += `<button class="pagination-btn ${i === currentPage ? 'active' : ''}" onclick="goToPage(${i})">${i}</button>`;
    }

    // Next button
    html += `<button class="pagination-btn" onclick="goToPage(${currentPage + 1})" ${currentPage === totalPages ? 'disabled' : ''}>&raquo;</button>`;

    controls.innerHTML = html;
  }

  window.goToPage = function (page) {
    const totalPages = Math.ceil(filteredReports.length / PAGE_SIZE);
    if (page < 1 || page > totalPages) return;
    currentPage = page;
    renderTable();
    // Scroll to top of table
    document.getElementById('reportsTable').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ==========================================
  // STATUS BADGE
  // ==========================================
  function getStatusBadge(status) {
    const labels = {
      'pending': 'Pending',
      'ditinjau': 'Ditinjau',
      'selesai': 'Selesai'
    };
    return `<span class="status-badge status-${status}">
      <span class="badge-dot"></span>
      ${labels[status] || status}
    </span>`;
  }

  // ==========================================
  // REPORT DETAIL MODAL
  // ==========================================
  window.openReport = function (reportId) {
    const report = allReports.find(r => r.id === reportId);
    if (!report) return;

    currentReportId = reportId;

    // Populate modal
    document.getElementById('modalTracking').textContent = report.tracking_code;
    document.getElementById('modalKategori').textContent = report.kategori;
    document.getElementById('modalDate').textContent = formatDate(report.created_at);
    document.getElementById('modalIsi').textContent = report.isi_laporan;
    document.getElementById('modalStatus').value = report.status;
    document.getElementById('modalNotes').value = report.admin_notes || '';

    // Show modal
    document.getElementById('reportModal').classList.add('show');
    document.body.style.overflow = 'hidden';
  };

  window.closeModal = function () {
    document.getElementById('reportModal').classList.remove('show');
    document.body.style.overflow = '';
    currentReportId = null;
  };

  // Close modal on overlay click
  document.addEventListener('click', (e) => {
    if (e.target.id === 'reportModal') {
      closeModal();
    }
  });

  // Close modal on Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
    }
  });

  // ==========================================
  // SAVE REPORT (Update Status & Notes)
  // ==========================================
  window.saveReport = async function () {
    if (!currentReportId) return;

    const newStatus = document.getElementById('modalStatus').value;
    const adminNotes = document.getElementById('modalNotes').value.trim();
    const saveBtn = document.getElementById('modalSaveBtn');
    const saveText = document.getElementById('modalSaveText');

    saveBtn.disabled = true;
    saveText.innerHTML = '<div class="spinner"></div> Menyimpan...';

    try {
      const client = getDB();
      if (!client) throw new Error('Koneksi database gagal.');

      const { error } = await client
        .from('laporan')
        .update({
          status: newStatus,
          admin_notes: adminNotes,
          updated_at: new Date().toISOString()
        })
        .eq('id', currentReportId);

      if (error) throw error;

      // Update local data
      const report = allReports.find(r => r.id === currentReportId);
      if (report) {
        report.status = newStatus;
        report.admin_notes = adminNotes;
        report.updated_at = new Date().toISOString();
      }

      // Refresh UI
      updateStats();
      applyFilters();
      closeModal();

      // Show success feedback (inline since no toast on admin page)
      showAdminToast('Laporan berhasil diperbarui!', 'success');

    } catch (err) {
      console.error('Save error:', err);
      showAdminToast('Gagal menyimpan: ' + (err.message || 'Coba lagi.'), 'error');
    } finally {
      saveBtn.disabled = false;
      saveText.textContent = '💾 Simpan Perubahan';
    }
  };

  // ==========================================
  // ADMIN TOAST (simple)
  // ==========================================
  function showAdminToast(message, type) {
    // Create toast if not exists
    let toast = document.getElementById('adminToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'adminToast';
      toast.style.cssText = `
        position: fixed; bottom: 24px; right: 24px; padding: 12px 20px;
        border-radius: 12px; font-size: 0.9rem; font-weight: 500;
        z-index: 9999; transform: translateY(100px); opacity: 0;
        transition: all 0.4s cubic-bezier(0.16, 1, 0.3, 1);
        display: flex; align-items: center; gap: 8px; max-width: 400px;
        font-family: 'Inter', sans-serif;
      `;
      document.body.appendChild(toast);
    }

    const icons = { success: '✅', error: '❌', info: 'ℹ️' };
    const colors = {
      success: '#10b981',
      error: '#ef4444',
      info: '#6366f1'
    };

    toast.innerHTML = `<span>${icons[type] || ''}</span> <span>${message}</span>`;
    toast.style.background = colors[type] || colors.info;
    toast.style.color = '#fff';

    requestAnimationFrame(() => {
      toast.style.transform = 'translateY(0)';
      toast.style.opacity = '1';
    });

    clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => {
      toast.style.transform = 'translateY(100px)';
      toast.style.opacity = '0';
    }, 3500);
  }

  // ==========================================
  // SIDEBAR & NAVIGATION
  // ==========================================
  window.toggleSidebar = function () {
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    sidebar.classList.toggle('open');
    overlay.classList.toggle('show');
  };

  // Close sidebar on overlay click
  document.addEventListener('click', (e) => {
    if (e.target.id === 'sidebarOverlay') {
      toggleSidebar();
    }
  });

  window.switchPage = function (page) {
    // Update active nav item
    document.querySelectorAll('.sidebar-nav-item').forEach(item => {
      item.classList.toggle('active', item.dataset.page === page);
    });

    // Update page title
    const titles = {
      'dashboard': { title: 'Dashboard', subtitle: 'Ringkasan laporan aspirasi mahasiswa' },
      'reports': { title: 'Kelola Laporan', subtitle: 'Lihat dan tindaklanjuti laporan masuk' }
    };

    const info = titles[page] || titles['dashboard'];
    document.getElementById('pageTitle').textContent = info.title;
    document.getElementById('pageSubtitle').textContent = info.subtitle;

    // Toggle views
    const dashboardView = document.getElementById('dashboardView');
    const reportsView = document.getElementById('reportsView');
    
    if (page === 'dashboard') {
      dashboardView.style.display = 'block';
      reportsView.style.display = 'none';
      if (categoryChartInstance) {
        categoryChartInstance.resize();
      }
    } else {
      dashboardView.style.display = 'none';
      reportsView.style.display = 'block';
    }

    // Close sidebar on mobile
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (sidebar.classList.contains('open')) {
      sidebar.classList.remove('open');
      overlay.classList.remove('show');
    }
  };

  // ==========================================
  // EXPORT TO EXCEL
  // ==========================================
  window.exportToExcel = function () {
    if (filteredReports.length === 0) {
      showAdminToast('Tidak ada data untuk diekspor.', 'error');
      return;
    }

    try {
      const dataToExport = filteredReports.map(r => ({
        'Kode Tracking': r.tracking_code,
        'Kategori': r.kategori || '-',
        'Isi Laporan': r.isi_laporan,
        'Status': r.status === 'pending' ? 'Pending' : (r.status === 'ditinjau' ? 'Ditinjau' : 'Selesai'),
        'Tanggal Masuk': formatDate(r.created_at),
        'Catatan Admin': r.admin_notes || '-'
      }));

      const worksheet = XLSX.utils.json_to_sheet(dataToExport);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Laporan_Aspirasi');

      const dateStr = new Date().toISOString().split('T')[0];
      XLSX.writeFile(workbook, `Backup_Laporan_Presma_${dateStr}.xlsx`);
      
      showAdminToast('Backup Excel berhasil diunduh.', 'success');
    } catch (err) {
      console.error('Export Excel error:', err);
      showAdminToast('Gagal mengekspor Excel.', 'error');
    }
  };

  // ==========================================
  // HTML ESCAPE (local copy for admin)
  // ==========================================
  function escapeHtml(text) {
    if (!text) return '';
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
    return text.replace(/[&<>"']/g, m => map[m]);
  }

  function formatDate(dateString) {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    }).format(date);
  }

  function formatDateShort(dateString) {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric', month: 'short', year: 'numeric'
    }).format(date);
  }

})();
