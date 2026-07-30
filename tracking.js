/* ============================================
   SpeakUp-Kampus — Tracking Page Logic
   Handles: tracking code lookup via Supabase RPC
   ============================================ */

(function () {
  'use strict';

  // ==========================================
  // DOM REFERENCES
  // ==========================================
  let trackingInput, trackBtn, trackBtnText;
  let loadingState, trackingResult, notFoundState;

  // ==========================================
  // INITIALIZATION
  // ==========================================
  document.addEventListener('DOMContentLoaded', () => {
    trackingInput = document.getElementById('trackingInput');
    trackBtn = document.getElementById('trackBtn');
    trackBtnText = document.getElementById('trackBtnText');
    loadingState = document.getElementById('loadingState');
    trackingResult = document.getElementById('trackingResult');
    notFoundState = document.getElementById('notFoundState');

    if (!trackingInput) return;

    // Auto-format input to uppercase
    trackingInput.addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase();
    });

    // Enter key to search
    trackingInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchTracking();
      }
    });

    // Check URL params for tracking code
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (code) {
      trackingInput.value = code.toUpperCase();
      searchTracking();
    }
  });

  // ==========================================
  // SEARCH TRACKING
  // ==========================================
  window.searchTracking = async function () {
    const code = trackingInput.value.trim().toUpperCase();

    // Validate format
    if (!code || !code.match(/^SPK-[A-Z0-9]{8}$/)) {
      showToast('Format kode tidak valid. Gunakan format SPK-XXXXXXXX.', 'error');
      trackingInput.focus();
      return;
    }

    // Hide previous results
    hideAllStates();
    showLoading(true);

    try {
      const db = getSupabase();
      if (!db) {
        throw new Error('Koneksi ke database gagal.');
      }

      // Call RPC function
      const { data, error } = await db.rpc('get_laporan_by_tracking', {
        p_code: code
      });

      if (error) throw error;

      if (!data || data.length === 0) {
        showLoading(false);
        showNotFound();
        return;
      }

      const report = data[0];
      showLoading(false);
      displayResult(report);

    } catch (err) {
      console.error('Tracking error:', err);
      showLoading(false);
      showToast(
        err.message || 'Gagal mencari laporan. Silakan coba lagi.',
        'error'
      );
    }
  };

  // ==========================================
  // DISPLAY RESULT
  // ==========================================
  function displayResult(report) {
    // Update timeline based on status
    updateTimeline(report.status);

    // Status badge
    const statusEl = document.getElementById('resultStatus');
    statusEl.innerHTML = getStatusBadge(report.status);

    // Category
    const kategoriEl = document.getElementById('resultKategori');
    kategoriEl.textContent = report.kategori;

    // Date
    const dateEl = document.getElementById('resultDate');
    dateEl.textContent = formatDate(report.created_at);

    // Content
    const isiEl = document.getElementById('resultIsi');
    isiEl.textContent = report.isi_laporan;

    // Admin notes
    const notesBox = document.getElementById('adminNotesBox');
    const notesText = document.getElementById('adminNotesText');

    if (report.admin_notes && report.admin_notes.trim()) {
      notesBox.style.display = 'block';
      notesText.textContent = report.admin_notes;
    } else {
      notesBox.style.display = 'none';
    }

    // Show result
    trackingResult.classList.add('show');
  }

  // ==========================================
  // TIMELINE UPDATE
  // ==========================================
  function updateTimeline(status) {
    const step1 = document.getElementById('step1');
    const step2 = document.getElementById('step2');
    const step3 = document.getElementById('step3');
    const progressBar = document.getElementById('progressBar');

    // Reset all steps
    [step1, step2, step3].forEach(s => {
      s.className = 'timeline-step';
    });

    // Determine progress based on status
    switch (status) {
      case 'pending':
        step1.classList.add('completed');
        progressBar.style.width = '0%';
        break;

      case 'ditinjau':
        step1.classList.add('completed');
        step2.classList.add('active');
        progressBar.style.width = '50%';
        break;

      case 'selesai':
        step1.classList.add('completed');
        step2.classList.add('completed');
        step3.classList.add('completed');
        progressBar.style.width = '100%';
        break;

      default:
        step1.classList.add('completed');
        progressBar.style.width = '0%';
    }
  }

  // ==========================================
  // STATUS BADGE HTML
  // ==========================================
  function getStatusBadge(status) {
    const labels = {
      'pending': 'Menunggu Tinjauan',
      'ditinjau': 'Sedang Ditinjau',
      'selesai': 'Selesai'
    };

    return `<span class="status-badge status-${status}">
      <span class="badge-dot"></span>
      ${labels[status] || status}
    </span>`;
  }

  // ==========================================
  // UI HELPERS
  // ==========================================
  function hideAllStates() {
    trackingResult.classList.remove('show');
    notFoundState.classList.remove('show');
  }

  function showLoading(show) {
    loadingState.style.display = show ? 'block' : 'none';
  }

  function showNotFound() {
    notFoundState.classList.add('show');
  }
})();
