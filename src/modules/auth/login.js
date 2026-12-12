import { api, getActiveSession, loginUser } from "../../services/auth.js";
import { syncDropdown } from "../../utils/dropdowns.js";
import { escapeHtml, setFeedback, setPasswordVisibility, showDialog, wirePasswordToggle } from "../../utils/ui.js";
import { pagePath } from "../../constants/workspaces.js";
import { getHomePath, getNextOnboardingStep, ONBOARDING_ROUTES } from "../../constants/onboarding.js";
import { sessionActiveMessage } from "../../constants/session.js";

const SESSION_FAILED_MESSAGE = "Login berhasil diproses tetapi sesi gagal dibuat. Coba lagi.";

const LOGIN_ERRORS = {
  InvalidCredentials: "NIS/NIP atau password salah. Periksa kembali isianmu.",
  CredentialsSignin: "NIS/NIP atau password salah. Periksa kembali isianmu.",
  AccountLocked: "Terlalu banyak percobaan. Coba lagi beberapa menit lagi atau minta reset password.",
  RateLimited: "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.",
  RegistrationPending: "Pendaftaranmu masih menunggu persetujuan. Hubungi Guru BK atau Admin.",
  AccessDisabled: "Akun ini belum aktif atau dinonaktifkan. Hubungi Guru BK atau Admin.",
  PasswordLoginOnly: "Akun siswa dan Guru BK masuk dengan NIS/NIP dan password.",
  AccessDenied: "Akses ditolak. Pastikan akun Google ini terdaftar sebagai Admin.",
  AccessIncomplete: "Peran atau penugasan akun belum lengkap. Hubungi Admin.",
  RegistrationRejected: "Pendaftaran sebelumnya ditolak. Hubungi Admin untuk meninjau kembali akunmu.",
  SessionExpired: "Sesi telah berakhir. Masuk kembali untuk melanjutkan.",
  ServiceUnavailable: "Layanan akun sementara tidak tersedia. Silakan coba lagi.",
  SheetsQuotaExceeded: "Kuota Google Sheets sedang habis. Coba lagi dalam beberapa saat.",
  OAuthSignin: "Tidak dapat terhubung ke layanan masuk Google. Periksa koneksi internet lalu coba lagi.",
  OAuthCallback: "Proses masuk Google dibatalkan atau gagal diverifikasi. Silakan coba lagi.",
  Callback: "Proses autentikasi tidak selesai. Silakan coba masuk kembali.",
  Configuration: "Konfigurasi autentikasi server belum lengkap. Hubungi pengelola sistem.",
};

const ADMIN_ERRORS = {
  AccessDenied: "Akun ini tidak memiliki akses admin. Coba akun Google lain.",
  AccessIncomplete: "Akun ini tidak memiliki akses admin. Coba akun Google lain.",
  PasswordLoginOnly: "Akun ini tidak memiliki akses admin. Coba akun Google lain.",
  RateLimited: "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.",
  OAuthCallback: "Proses masuk dibatalkan. Silakan coba lagi.",
  Callback: "Proses masuk dibatalkan. Silakan coba lagi.",
  OAuthSignin: "Tidak dapat terhubung. Periksa koneksi internetmu.",
  ServiceUnavailable: "Tidak dapat terhubung. Periksa koneksi internetmu.",
};

const roleCopy = {
  student: {
    label: "NIS",
    fullName: "Nomor Induk Siswa",
    placeholder: "Masukkan NIS",
    help: "Gunakan NIS yang tertera di kartu pelajar.",
    emptyIdentifier: "Masukkan NIS terlebih dahulu.",
    invalidLogin: "NIS atau password salah. Periksa lagi, ya.",
    register: "Daftar akun siswa",
    registerTitle: "Daftar akun siswa",
    registerLead: "Buat akun dengan NIS dan password. Guru BK di sekolahmu akan meninjau pendaftaran sebelum akses dibuka.",
    forgotTitle: "Lupa password siswa",
    forgotLead: "Masukkan NIS. Permintaan akan diteruskan ke Guru BK di sekolahmu.",
    forgotHelp: "Datang ke Guru BK di sekolahmu untuk mengambil password sementara. Setelah masuk, kamu wajib membuat password baru.",
    forgotDone: "Permintaan dicatat. Hubungi Guru BK di sekolahmu untuk mengambil password sementara.",
    registered: "Pendaftaran terkirim. Tunggu persetujuan Guru BK di sekolahmu, lalu masuk dengan NIS dan password.",
  },
  bk: {
    label: "NIP",
    fullName: "Nomor Induk Pegawai",
    placeholder: "Masukkan NIP",
    help: "",
    emptyIdentifier: "Masukkan NIP terlebih dahulu.",
    invalidLogin: "NIP atau password salah. Periksa lagi, ya.",
    register: "Daftar",
    registerTitle: "Daftar akun Guru BK",
    registerLead: "Buat akun dengan NIP dan password. Admin akan meninjau pendaftaran sebelum akses dibuka.",
    forgotTitle: "Lupa password Guru BK",
    forgotLead: "Masukkan NIP. Permintaan akan diteruskan ke Admin.",
    forgotHelp: "Hubungi Admin untuk mengambil password sementara. Setelah masuk, kamu wajib membuat password baru.",
    forgotDone: "Permintaan dicatat. Hubungi Admin untuk mengambil password sementara.",
    registered: "Pendaftaran terkirim. Tunggu persetujuan Admin, lalu masuk dengan NIP dan password.",
  },
};

export function setupLogin({ demo = false, adminLogin = false, workspace = "", section = "" }) {
  const root = document.getElementById("focura");
  const authView = document.getElementById("auth-view");
  const loading = document.getElementById("workspace-loading");
  const googleButton = document.getElementById("btn-google-login");
  const googleLabel = document.getElementById("auth-button-label");
  const googleMark = googleButton.querySelector(".google-mark");
  const demoIcon = googleButton.querySelector(".auth-demo-icon");
  const standard = document.getElementById("standard-login");
  const demoChoice = document.getElementById("demo-account-choice");
  const demoAccount = document.getElementById("demo-account");
  const form = document.getElementById("form-password-login");
  const identifier = document.getElementById("login-identifier");
  const identifierLabel = document.getElementById("login-identifier-label");
  const identifierHint = document.getElementById("login-identifier-hint");
  const identifierTooltip = document.getElementById("login-identifier-tooltip");
  const identifierHelp = document.getElementById("login-identifier-help");
  const identifierError = document.getElementById("login-identifier-error");
  const password = document.getElementById("login-password");
  const passwordToggle = document.getElementById("btn-toggle-password");
  const passwordError = document.getElementById("login-password-error");
  const submit = document.getElementById("btn-password-login");
  const submitLabel = document.getElementById("password-login-label");
  const alertEl = document.getElementById("auth-alert");
  const statusEl = document.getElementById("auth-status");
  const forgotButton = document.getElementById("btn-forgot-password");
  const registerButton = document.getElementById("btn-open-register");
  const bkRegisterNote = document.getElementById("bk-register-note");
  const title = document.getElementById("login-title");
  const footerNote = document.getElementById("auth-footer-note");
  const adminTopbar = document.getElementById("admin-topbar");
  const adminBadge = document.getElementById("admin-badge");
  const adminError = document.getElementById("admin-error");
  const adminNote = document.getElementById("admin-login-note");
  const adminLinksRow = document.getElementById("admin-links-row");
  const adminBackLink = document.getElementById("admin-back-link");
  const adminPrivacyLink = document.getElementById("admin-privacy-link");
  const googleConfigured = root.dataset.googleConfigured === "true";
  const oauthTesting = root.dataset.oauthTesting === "true";
  const tabs = [...document.querySelectorAll(".auth-role-tab")];
  let role = "student";
  let registrationOptions;
  let hasCredentialError = false;

  const setAlert = (message = "") => { alertEl.textContent = message; };
  const setStatus = (message = "") => { statusEl.textContent = message; };

  function setFieldError(errorEl, inputEl, message = "") {
    if (!errorEl) return;
    const textEl = errorEl.querySelector("span");
    if (textEl) textEl.textContent = message;
    else errorEl.textContent = message;
    errorEl.hidden = !message;
    if (message) inputEl?.setAttribute("aria-invalid", "true");
    else inputEl?.removeAttribute("aria-invalid");
  }

  function clearFieldErrors() {
    hasCredentialError = false;
    setFieldError(identifierError, identifier, "");
    setFieldError(passwordError, password, "");
    setFieldError(adminError, null, "");
  }

  function destination() {
    const query = new URLSearchParams(window.location.search);
    query.delete("error");
    query.delete("pendaftaran");
    const search = query.toString();
    return (workspace ? pagePath(workspace, section) : "/") + (search ? `?${search}` : "");
  }

  function setRole(nextRole) {
    role = nextRole === "bk" ? "bk" : "student";
    const copy = roleCopy[role];
    for (const tab of tabs) {
      const active = tab.dataset.role === role;
      tab.classList.toggle("is-active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    identifierLabel.textContent = copy.label;
    if (identifierHint) identifierHint.setAttribute("aria-label", `Kepanjangan ${copy.label}: ${copy.fullName}`);
    if (identifierTooltip) identifierTooltip.textContent = copy.fullName;
    if (identifierHelp) {
      identifierHelp.textContent = copy.help;
      identifierHelp.hidden = role !== "student";
    }
    if (role === "student" && identifierHelp) identifier.setAttribute("aria-describedby", "login-identifier-help");
    else identifier.removeAttribute("aria-describedby");
    identifier.placeholder = copy.placeholder;
    identifier.setAttribute("aria-label", copy.label);
    identifier.inputMode = role === "student" ? "numeric" : "text";
    registerButton.textContent = copy.register;
    registerButton.hidden = role !== "student";
    if (bkRegisterNote) bkRegisterNote.hidden = role !== "bk";
    clearFieldErrors();
  }

  function setBusy(busy, label = "Masuk") {
    form.querySelectorAll("input, button").forEach((control) => { control.disabled = busy; });
    for (const control of [forgotButton, registerButton, ...tabs]) {
      if (control) control.disabled = busy;
    }
    googleButton.disabled = busy || (adminLogin && !googleConfigured);
    submit.classList.toggle("is-loading", busy);
    submitLabel.textContent = busy ? "Memproses..." : label;
  }

  function show() {
    if (loading) loading.hidden = true;
    document.getElementById("student-app-view")?.classList.add("hidden");
    document.getElementById("admin-app-view")?.classList.add("hidden");
    authView.classList.remove("hidden");
    authView.classList.add("is-visible");
    setAlert("");
    setStatus("");
    clearFieldErrors();
    setPasswordVisibility(password, passwordToggle, false);
    googleButton.classList.remove("is-loading");
    submit.classList.remove("is-loading");
    form.reset();
    form.querySelectorAll("input, button").forEach((control) => { control.disabled = false; });
    if (demo) {
      googleButton.hidden = false;
      googleButton.disabled = false;
      googleButton.classList.remove("btn-google");
      googleButton.classList.add("btn-primary");
      googleMark?.classList.add("hidden");
      demoIcon?.classList.remove("hidden");
      demoChoice.classList.remove("hidden");
      standard.hidden = true;
      if (adminTopbar) adminTopbar.hidden = true;
      if (adminBadge) adminBadge.hidden = true;
      if (adminLinksRow) adminLinksRow.hidden = true;
      if (adminBackLink) adminBackLink.hidden = true;
      if (adminPrivacyLink) adminPrivacyLink.hidden = true;
      adminNote.hidden = true;
      adminNote.classList.add("hidden");
      title.textContent = "Masuk ke Focura";
      footerNote.textContent = "Mode demo lokal. Semua perubahan hanya tersimpan sementara di memori.";
      googleLabel.textContent = demoAccount.value === "admin" ? "Masuk sebagai Admin Demo" : "Masuk ke Demo";
    } else if (adminLogin) {
      googleButton.hidden = false;
      googleButton.disabled = !googleConfigured;
      googleButton.classList.add("btn-google");
      googleButton.classList.remove("btn-primary");
      googleMark?.classList.remove("hidden");
      demoIcon?.classList.add("hidden");
      demoChoice.classList.add("hidden");
      standard.hidden = true;
      if (adminTopbar) adminTopbar.hidden = false;
      if (adminBadge) adminBadge.hidden = false;
      if (adminLinksRow) adminLinksRow.hidden = false;
      if (adminBackLink) adminBackLink.hidden = false;
      if (adminPrivacyLink) adminPrivacyLink.hidden = false;
      adminNote.hidden = false;
      adminNote.classList.remove("hidden");
      title.textContent = "Masuk ke Ruang Pusat";
      footerNote.textContent = "";
      googleLabel.textContent = googleConfigured ? "Masuk dengan Google" : "Google OAuth belum tersedia";
      adminNote.textContent = !googleConfigured
        ? "Google OAuth belum dikonfigurasi di server. Hubungi pengelola sistem sebelum mencoba masuk."
        : oauthTesting
          ? "Akses khusus Admin. Jika aplikasi Google OAuth masih berstatus Testing, pastikan email admin terdaftar sebagai penguji."
          : "Akses khusus Admin. Gunakan akun Google yang sudah didaftarkan sebagai admin.";
    } else {
      googleButton.hidden = true;
      demoChoice.classList.add("hidden");
      standard.hidden = false;
      if (adminTopbar) adminTopbar.hidden = true;
      if (adminBadge) adminBadge.hidden = true;
      if (adminLinksRow) adminLinksRow.hidden = true;
      if (adminBackLink) adminBackLink.hidden = true;
      if (adminPrivacyLink) adminPrivacyLink.hidden = true;
      adminNote.hidden = true;
      adminNote.classList.add("hidden");
      title.textContent = "Masuk ke Focura";
      footerNote.textContent = "";
      setRole(role);
      setBusy(false);
      identifier.focus();
    }
  }

  function showQueryMessages() {
    const query = new URLSearchParams(window.location.search);
    const error = query.get("error");
    if (error) {
      const activeMessage = error === "SessionActive" ? sessionActiveMessage(query.get("retryAfterMinutes")) : "";
      if (!activeMessage && !LOGIN_ERRORS[error] && !ADMIN_ERRORS[error]) {
        console.error("Login gagal dengan kode:", error);
      }
      if (adminLogin) {
        setAlert("");
        setFieldError(adminError, null, activeMessage || ADMIN_ERRORS[error] || LOGIN_ERRORS[error] || SESSION_FAILED_MESSAGE);
      } else {
        setAlert(activeMessage || LOGIN_ERRORS[error] || SESSION_FAILED_MESSAGE);
      }
    }
    if (query.get("pendaftaran") === "tertunda") {
      setStatus("Pendaftaran menunggu persetujuan. Masuk kembali setelah akun diaktifkan.");
    }
  }

  async function loadRegistrationOptions() {
    if (!registrationOptions) registrationOptions = await api("public/options");
    return registrationOptions;
  }

  function schoolOptions(schools, selected = "") {
    return [["", "Pilih sekolah"], ...schools.map(({ id, name }) => [id, name])]
      .map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`)
      .join("");
  }

  function classOptions(classes, selected = "") {
    return [["", "Belum memiliki kelas"], ...classes.map(({ id, name }) => [id, name])]
      .map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`)
      .join("");
  }

  async function openRegistration(selectedRole = role) {
    const copy = roleCopy[selectedRole];
    setAlert("");
    setStatus("");
    let options;
    try {
      options = await loadRegistrationOptions();
    } catch (error) {
      setAlert(error.message);
      return;
    }
    if (!options.schools.length) {
      setAlert("Belum ada sekolah terdaftar. Hubungi Admin sebelum mendaftar.");
      return;
    }
    const dialog = showDialog(root, copy.registerTitle, `
      <p class="auth-dialog-lead">${escapeHtml(copy.registerLead)}</p>
      <form class="workspace-form auth-register-form" novalidate>
        <label>Nama lengkap
          <input class="form-control" name="fullName" maxlength="120" autocomplete="name" required>
        </label>
        <div class="workspace-field">
          <div class="auth-label-row">
            <label for="register-identifier">${copy.label}</label>
            <span class="auth-hint-wrap">
              <button type="button" class="auth-hint-trigger" aria-label="Kepanjangan ${copy.label}: ${copy.fullName}">
                <svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#alert-circle" /></svg>
              </button>
              <span class="auth-hint-tooltip" role="tooltip">${escapeHtml(copy.fullName)}</span>
            </span>
          </div>
          <input id="register-identifier" class="form-control" name="identifier" maxlength="30" autocomplete="username"
            inputmode="${selectedRole === "student" ? "numeric" : "text"}" required>
        </div>
        <label>Sekolah
          <select class="form-control" name="schoolId" required>${schoolOptions(options.schools)}</select>
        </label>
        ${selectedRole === "student" ? `<label data-class-field>Kelas
          <select class="form-control" name="classId">${classOptions([])}</select>
        </label>` : ""}
        <div class="workspace-field">
          <label for="register-password">Password</label>
          <div class="auth-password-wrap">
            <input id="register-password" class="form-control" name="password" type="password" minlength="8" maxlength="128"
              autocomplete="new-password" required>
            <button type="button" class="auth-password-toggle" aria-label="Tampilkan password" aria-pressed="false">
              <svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#eye" /></svg>
            </button>
          </div>
        </div>
        <div class="workspace-field">
          <label for="register-confirm-password">Ulangi password</label>
          <div class="auth-password-wrap">
            <input id="register-confirm-password" class="form-control" name="confirmPassword" type="password" minlength="8" maxlength="128"
              autocomplete="new-password" required>
            <button type="button" class="auth-password-toggle" aria-label="Tampilkan password" aria-pressed="false">
              <svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#eye" /></svg>
            </button>
          </div>
        </div>
        <div class="workspace-actions"><button type="submit" class="btn btn-primary">Kirim</button></div>
      </form>`);
    const registerForm = dialog.querySelector("form");
    registerForm.querySelectorAll(".auth-password-wrap").forEach((wrap) => {
      wirePasswordToggle(wrap.querySelector("input"), wrap.querySelector(".auth-password-toggle"));
    });
    const feedback = dialog.querySelector(".workspace-feedback");
    const schoolSelect = registerForm.elements.schoolId;
    const classField = registerForm.querySelector("[data-class-field]");
    const classSelect = classField?.querySelector("select");
    const syncClasses = () => {
      if (!classSelect) return;
      const school = options.schools.find(({ id }) => id === schoolSelect.value);
      classSelect.innerHTML = classOptions(school?.classes || []);
      syncDropdown(classSelect);
    };
    schoolSelect.addEventListener("change", syncClasses);
    syncClasses();
    registerForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!registerForm.reportValidity()) return;
      const values = Object.fromEntries(new FormData(registerForm));
      if (values.password !== values.confirmPassword) {
        setFeedback(feedback, "Ulangi password dengan isian yang sama.", "error");
        return;
      }
      const submitButton = registerForm.querySelector('button[type="submit"]');
      submitButton.disabled = true;
      submitButton.textContent = "Mengirim…";
      setFeedback(feedback, "");
      try {
        await api("public/register", "POST", {
          role: selectedRole,
          fullName: values.fullName,
          identifier: values.identifier,
          schoolId: values.schoolId,
          classId: selectedRole === "student" ? values.classId || null : undefined,
          password: values.password,
        });
        dialog.close();
        setStatus(copy.registered);
        setRole(selectedRole);
      } catch (error) {
        if (!error?.redirecting) setFeedback(feedback, error.message, "error");
      } finally {
        if (submitButton.isConnected) {
          submitButton.disabled = false;
          submitButton.textContent = "Kirim";
        }
      }
    });
    registerForm.elements.fullName.focus();
  }

  async function openForgot(selectedRole = role) {
    const copy = roleCopy[selectedRole];
    setAlert("");
    setStatus("");
    const dialog = showDialog(root, copy.forgotTitle, `
      <p class="auth-dialog-lead">${escapeHtml(copy.forgotLead)}</p>
      <form class="workspace-form" novalidate>
        <div class="workspace-field">
          <div class="auth-label-row">
            <label for="forgot-identifier">${copy.label}</label>
            <span class="auth-hint-wrap">
              <button type="button" class="auth-hint-trigger" aria-label="Kepanjangan ${copy.label}: ${copy.fullName}">
                <svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#alert-circle" /></svg>
              </button>
              <span class="auth-hint-tooltip" role="tooltip">${escapeHtml(copy.fullName)}</span>
            </span>
          </div>
          <input id="forgot-identifier" class="form-control" name="identifier" maxlength="30" autocomplete="username"
            inputmode="${selectedRole === "student" ? "numeric" : "text"}" required
            value="${escapeHtml(selectedRole === role ? identifier.value.trim() : "")}">
        </div>
        <p class="auth-dialog-note">${escapeHtml(copy.forgotHelp)}</p>
        <div class="workspace-actions"><button type="submit" class="btn btn-primary">Kirim</button></div>
      </form>`);
    const forgotForm = dialog.querySelector("form");
    const feedback = dialog.querySelector(".workspace-feedback");
    forgotForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!forgotForm.reportValidity()) return;
      const values = Object.fromEntries(new FormData(forgotForm));
      const submitButton = forgotForm.querySelector('button[type="submit"]');
      submitButton.disabled = true;
      submitButton.textContent = "Mengirim…";
      setFeedback(feedback, "");
      try {
        await api("public/forgot", "POST", { role: selectedRole, identifier: values.identifier });
        dialog.close();
        setStatus(copy.forgotDone);
        setRole(selectedRole);
      } catch (error) {
        if (!error?.redirecting) setFeedback(feedback, error.message, "error");
      } finally {
        if (submitButton.isConnected) {
          submitButton.disabled = false;
          submitButton.textContent = "Kirim";
        }
      }
    });
    forgotForm.elements.identifier.focus();
  }

  for (const tab of tabs) {
    tab.addEventListener("click", () => setRole(tab.dataset.role));
    tab.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = tabs.indexOf(tab);
      const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
        : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next].focus();
      setRole(tabs[next].dataset.role);
    });
  }
  registerButton.addEventListener("click", () => openRegistration());
  forgotButton.addEventListener("click", () => openForgot());
  wirePasswordToggle(password, passwordToggle);
  identifier.addEventListener("input", () => {
    if (hasCredentialError) clearFieldErrors();
    else setFieldError(identifierError, identifier, "");
  });
  password.addEventListener("input", () => {
    if (hasCredentialError) clearFieldErrors();
    else setFieldError(passwordError, password, "");
  });

  if (!demo && !adminLogin) {
    // Ketuk logo lima kali dengan jeda maksimal 2 detik untuk membuka halaman khusus Admin.
    const logo = document.querySelector(".auth-logo-row");
    let tapCount = 0;
    let lastTapAt = 0;
    let tapResetTimer = 0;
    const clearTapTimer = () => {
      if (tapResetTimer) {
        window.clearTimeout(tapResetTimer);
        tapResetTimer = 0;
      }
    };
    const resetTaps = () => {
      tapCount = 0;
      lastTapAt = 0;
      clearTapTimer();
    };
    logo?.addEventListener("click", () => {
      const now = Date.now();
      tapCount = lastTapAt && now - lastTapAt <= 2000 ? tapCount + 1 : 1;
      lastTapAt = now;
      clearTapTimer();
      if (tapCount >= 5) {
        resetTaps();
        window.location.assign("/masuk-admin");
        return;
      }
      tapResetTimer = window.setTimeout(resetTaps, 2000);
    });
    root.addEventListener("focura:cleanup", resetTaps);
    window.addEventListener("pagehide", resetTaps);
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearFieldErrors();
    setAlert("");
    setStatus("");
    const idValue = identifier.value.trim();
    const pwValue = password.value;
    let firstInvalid = null;
    if (!idValue) {
      setFieldError(identifierError, identifier, roleCopy[role].emptyIdentifier);
      firstInvalid = identifier;
    }
    if (!pwValue) {
      setFieldError(passwordError, password, "Masukkan password terlebih dahulu.");
      firstInvalid ??= password;
    } else if (pwValue.length < 8) {
      setFieldError(passwordError, password, "Password minimal 8 karakter.");
      firstInvalid ??= password;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }
    setBusy(true);
    try {
      const result = await loginUser("password", destination(), {
        role,
        identifier: idValue,
        password: pwValue,
        redirect: false,
      });
      if (result?.error) {
        if (result.error === "InvalidCredentials" || result.error === "CredentialsSignin") {
          hasCredentialError = true;
          setFieldError(passwordError, password, roleCopy[role].invalidLogin);
          identifier.setAttribute("aria-invalid", "true");
        } else if (result.error === "SessionActive") {
          setAlert(sessionActiveMessage(result.retryAfterMinutes));
        } else if (LOGIN_ERRORS[result.error]) {
          setAlert(LOGIN_ERRORS[result.error]);
        } else {
          console.error("Login gagal:", result.error, { status: result.status });
          setAlert(SESSION_FAILED_MESSAGE);
        }
        setBusy(false);
        return;
      }
      if (!result?.ok) {
        console.error("Login tidak menghasilkan sesi:", result?.error || "UnknownLoginError", { status: result?.status });
        setAlert(SESSION_FAILED_MESSAGE);
        setBusy(false);
        return;
      }
      let sessionUser = null;
      try {
        sessionUser = await getActiveSession();
      } catch (sessionError) {
        console.error("Pemeriksaan sesi pasca-login gagal:", sessionError?.code || sessionError?.message || "SessionCheckFailed");
      }
      if (!sessionUser) {
        console.error(`Sesi tidak aktif setelah kredensial diterima (status=${result.status}, url=${result.url || "-"}).`);
        setAlert(SESSION_FAILED_MESSAGE);
        setBusy(false);
        return;
      }
      let targetUrl = result.url || destination();
      try {
        const parsedTarget = new URL(targetUrl, window.location.href);
        if (parsedTarget.origin !== window.location.origin || parsedTarget.searchParams.has("error") || parsedTarget.pathname === "/masuk-admin") {
          targetUrl = getHomePath(sessionUser);
        }
      } catch {
        targetUrl = getHomePath(sessionUser);
      }
      if (!sessionUser.mustChangePassword) {
        const nextStep = getNextOnboardingStep(sessionUser);
        if (nextStep !== getHomePath(sessionUser) && nextStep !== ONBOARDING_ROUTES.tutorial) {
          targetUrl = nextStep;
        }
      }
      window.location.assign(targetUrl);
    } catch (error) {
      console.error("Login gagal dimulai:", error?.code || error?.message || "LoginRequestFailed");
      setAlert(error.message || "Login gagal dimulai. Silakan coba lagi.");
      setBusy(false);
    }
  });

  demoAccount.addEventListener("change", () => {
    googleLabel.textContent = demoAccount.value === "admin" ? "Masuk sebagai Admin Demo" : "Masuk ke Demo";
  });

  googleButton.addEventListener("click", async () => {
    if (demo) {
      const destinations = { admin: "/admin", bk: "/bk", student: "/", "student-other": "/" };
      try {
        const result = await loginUser("demo", destinations[demoAccount.value] || "/", { demoAccount: demoAccount.value });
        if (result?.error) {
          console.error("Login demo gagal:", result.error);
          setAlert(LOGIN_ERRORS[result.error] || SESSION_FAILED_MESSAGE);
        }
      } catch (error) {
        console.error("Login demo gagal:", error?.code || error?.message || "DemoLoginFailed");
        setAlert("Login demo gagal dimulai. Silakan coba lagi.");
      }
      return;
    }
    if (!adminLogin || !googleConfigured || googleButton.disabled) return;
    setAlert("");
    setFieldError(adminError, null, "");
    googleButton.classList.add("is-loading");
    googleButton.disabled = true;
    googleLabel.textContent = "Menghubungkan ke Google...";
    try {
      const result = await loginUser("google", "/admin");
      if (result?.error) {
        console.error("Login Google gagal:", result.error);
        googleButton.classList.remove("is-loading");
        googleButton.disabled = !googleConfigured;
        googleLabel.textContent = googleConfigured ? "Masuk dengan Google" : "Google OAuth belum tersedia";
        setFieldError(adminError, null, ADMIN_ERRORS[result.error] || LOGIN_ERRORS[result.error] || SESSION_FAILED_MESSAGE);
      }
    } catch (error) {
      console.error("Login Google gagal:", error?.code || error?.message || "GoogleLoginFailed");
      googleButton.classList.remove("is-loading");
      googleButton.disabled = !googleConfigured;
      googleLabel.textContent = googleConfigured ? "Masuk dengan Google" : "Google OAuth belum tersedia";
      setFieldError(adminError, null, "Tidak dapat terhubung. Periksa koneksi internetmu.");
    }
  });

  return { show, showQueryMessages, setAlert };
}
