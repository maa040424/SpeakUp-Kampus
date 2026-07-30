/* ============================================
   SpeakUp-Kampus — Form Submission Logic
   Handles: validation, anti-spam, Supabase insert
   ============================================ */

(function () {
  'use strict';

  // ==========================================
  // CONSTANTS
  // ==========================================
  const COOLDOWN_SECONDS = 60;
  const MIN_CHARS = 20;
  const MAX_CHARS = 2000;
  const VALID_CATEGORIES = ['Akademik', 'Fasilitas', 'Pelayanan', 'Organisasi', 'Lainnya'];
  const COOLDOWN_KEY = 'speakup_last_submit';

  // ==========================================
  // DOM REFERENCES
  // ==========================================
  let form, kategoriSelect, isiTextarea, agreementCheckbox;
  let submitBtn, submitText, charCounter;
  let formState, successState, trackingCodeDisplay;
  let honeypotField;

  // ==========================================
  // INITIALIZATION
  // ==========================================
  document.addEventListener('DOMContentLoaded', () => {
    form = document.getElementById('laporForm');
    kategoriSelect = document.getElementById('kategori');
    isiTextarea = document.getElementById('isiLaporan');
    agreementCheckbox = document.getElementById('agreement');
    submitBtn = document.getElementById('submitBtn');
    submitText = document.getElementById('submitText');
    charCounter = document.getElementById('charCounter');
    formState = document.getElementById('formState');
    successState = document.getElementById('successState');
    trackingCodeDisplay = document.getElementById('trackingCodeDisplay');
    honeypotField = document.getElementById('website');

    if (!form) return;

    // Event listeners
    isiTextarea.addEventListener('input', handleTextareaInput);
    agreementCheckbox.addEventListener('change', validateForm);
    kategoriSelect.addEventListener('change', validateForm);
    form.addEventListener('submit', handleSubmit);

    // Check if there's an active cooldown
    checkCooldown();
  });

  // ==========================================
  // CHARACTER COUNTER
  // ==========================================
  function handleTextareaInput() {
    const len = isiTextarea.value.length;
    charCounter.textContent = `${len} / ${MAX_CHARS} karakter`;

    if (len > 0 && len < MIN_CHARS) {
      charCounter.className = 'char-counter warning';
      charCounter.textContent += ` (min. ${MIN_CHARS})`;
    } else if (len >= MAX_CHARS * 0.9) {
      charCounter.className = 'char-counter warning';
    } else {
      charCounter.className = 'char-counter';
    }

    validateForm();
  }

  // ==========================================
  // FORM VALIDATION
  // ==========================================
  function validateForm() {
    const hasKategori = kategoriSelect.value && VALID_CATEGORIES.includes(kategoriSelect.value);
    const textLen = isiTextarea.value.trim().length;
    const hasValidText = textLen >= MIN_CHARS && textLen <= MAX_CHARS;
    const hasAgreement = agreementCheckbox.checked;
    const notInCooldown = !isInCooldown();

    submitBtn.disabled = !(hasKategori && hasValidText && hasAgreement && notInCooldown);
  }

  // ==========================================
  // COOLDOWN MANAGEMENT
  // ==========================================
  function isInCooldown() {
    const lastSubmit = localStorage.getItem(COOLDOWN_KEY);
    if (!lastSubmit) return false;
    const elapsed = (Date.now() - parseInt(lastSubmit)) / 1000;
    return elapsed < COOLDOWN_SECONDS;
  }

  function getRemainingCooldown() {
    const lastSubmit = localStorage.getItem(COOLDOWN_KEY);
    if (!lastSubmit) return 0;
    const elapsed = (Date.now() - parseInt(lastSubmit)) / 1000;
    return Math.max(0, Math.ceil(COOLDOWN_SECONDS - elapsed));
  }

  function setCooldown() {
    localStorage.setItem(COOLDOWN_KEY, Date.now().toString());
  }

  function checkCooldown() {
    if (isInCooldown()) {
      startCooldownTimer();
    }
  }

  function startCooldownTimer() {
    submitBtn.disabled = true;

    const timer = setInterval(() => {
      const remaining = getRemainingCooldown();
      if (remaining <= 0) {
        clearInterval(timer);
        submitText.textContent = 'Kirim Aspirasi Anonim';
        validateForm();
        return;
      }
      submitText.textContent = `Tunggu ${remaining} detik...`;
    }, 1000);

    // Immediate update
    const remaining = getRemainingCooldown();
    submitText.textContent = `Tunggu ${remaining} detik...`;
  }

  // ==========================================
  // FORM SUBMISSION
  // ==========================================
  async function handleSubmit(e) {
    e.preventDefault();

    // Anti-spam: honeypot check
    if (honeypotField && honeypotField.value) {
      // Bot detected — silently "succeed" to confuse the bot
      fakeSuccess();
      return;
    }

    // Anti-spam: cooldown check
    if (isInCooldown()) {
      showToast(`Harap tunggu ${getRemainingCooldown()} detik sebelum mengirim lagi.`, 'error');
      return;
    }

    // Validate again
    const kategori = kategoriSelect.value;
    const isiLaporan = isiTextarea.value.trim();

    if (!VALID_CATEGORIES.includes(kategori)) {
      showToast('Pilih kategori yang valid.', 'error');
      return;
    }

    if (isiLaporan.length < MIN_CHARS || isiLaporan.length > MAX_CHARS) {
      showToast(`Isi laporan harus ${MIN_CHARS}-${MAX_CHARS} karakter.`, 'error');
      return;
    }

    if (!agreementCheckbox.checked) {
      showToast('Setujui pernyataan penggunaan bertanggung jawab.', 'error');
      return;
    }

    // Set loading state
    setLoading(true);

    try {
      const db = getSupabase();
      if (!db) {
        throw new Error('Koneksi ke database gagal. Pastikan konfigurasi Supabase sudah benar.');
      }

      // Generate tracking code
      const trackingCode = generateTrackingCode();

      // Insert to Supabase
      const { data, error } = await db
        .from('laporan')
        .insert([{
          kategori: kategori,
          isi_laporan: isiLaporan,
          tracking_code: trackingCode
        }]);

      if (error) {
        // Handle specific errors
        if (error.code === '23505') {
          // Duplicate tracking code (extremely rare) — retry once
          const retryCode = generateTrackingCode();
          const { error: retryError } = await db
            .from('laporan')
            .insert([{
              kategori: kategori,
              isi_laporan: isiLaporan,
              tracking_code: retryCode
            }]);

          if (retryError) throw retryError;
          showSuccess(retryCode);
        } else {
          throw error;
        }
      } else {
        showSuccess(trackingCode);
      }

      // Set cooldown
      setCooldown();

    } catch (err) {
      console.error('Submit error:', err);
      showToast(
        err.message || 'Gagal mengirim laporan. Silakan coba lagi.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }

  // ==========================================
  // UI STATE MANAGEMENT
  // ==========================================
  function setLoading(loading) {
    if (loading) {
      submitBtn.disabled = true;
      submitText.innerHTML = '';
      const spinner = document.createElement('div');
      spinner.className = 'spinner';
      submitBtn.insertBefore(spinner, submitText);
      submitText.textContent = 'Mengirim...';
    } else {
      const spinner = submitBtn.querySelector('.spinner');
      if (spinner) spinner.remove();
      submitText.textContent = 'Kirim Aspirasi Anonim';
    }
  }

  function showSuccess(trackingCode) {
    // Hide form, show success
    formState.style.display = 'none';
    successState.classList.add('show');
    trackingCodeDisplay.textContent = trackingCode;

    // Scroll to top
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function fakeSuccess() {
    // Show fake success for bots
    formState.style.display = 'none';
    successState.classList.add('show');
    trackingCodeDisplay.textContent = 'SPK-XXXXXXXX';
  }

  // ==========================================
  // GLOBAL FUNCTIONS (called from HTML)
  // ==========================================
  window.resetForm = function () {
    formState.style.display = 'block';
    successState.classList.remove('show');

    // Reset form fields
    form.reset();
    charCounter.textContent = `0 / ${MAX_CHARS} karakter`;
    charCounter.className = 'char-counter';

    // Check cooldown
    checkCooldown();
    validateForm();

    // Scroll to top
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  window.copyTrackingCode = function () {
    const code = trackingCodeDisplay.textContent;
    const copyBtn = document.getElementById('copyCodeBtn');

    navigator.clipboard.writeText(code).then(() => {
      copyBtn.textContent = '✅ Tersalin!';
      copyBtn.classList.add('copied');
      showToast('Kode tracking berhasil disalin!', 'success');

      setTimeout(() => {
        copyBtn.textContent = '📋 Salin';
        copyBtn.classList.remove('copied');
      }, 2000);
    }).catch(() => {
      // Fallback for older browsers
      const textarea = document.createElement('textarea');
      textarea.value = code;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);

      copyBtn.textContent = '✅ Tersalin!';
      copyBtn.classList.add('copied');
      showToast('Kode tracking berhasil disalin!', 'success');

      setTimeout(() => {
        copyBtn.textContent = '📋 Salin';
        copyBtn.classList.remove('copied');
      }, 2000);
    });
  };
})();
