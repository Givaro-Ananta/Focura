import { api, logoutUser } from "../../services/auth.js";
import { escapeHtml, setFeedback, showToast, wirePasswordToggle } from "../../utils/ui.js";

export function openChangePasswordDialog({ required = false, name = "", onSuccess } = {}) {
  const host = document.getElementById("focura") || document.body;
  const dialog = document.createElement("dialog");
  dialog.className = "workspace-dialog password-dialog";
  const headingId = `password-dialog-title-${Date.now()}`;
  dialog.setAttribute("aria-labelledby", headingId);
  dialog.innerHTML = `
    <div class="workspace-dialog-heading">
      <h2 id="${headingId}">${required ? "Buat password baru" : "Ubah password"}</h2>
      ${required ? "" : '<button type="button" class="workspace-dialog-close" data-password-action="close" aria-label="Tutup" title="Tutup"><svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#x-mark" /></svg></button>'}
    </div>
    ${required ? `<p class="password-dialog-lead">Password sementara${name ? ` untuk <strong>${escapeHtml(name)}</strong>` : ""} sudah dipakai. Buat password baru sebelum melanjutkan ke ruang Focura.</p>` : ""}
    <form class="workspace-form" novalidate>
      <div class="workspace-field">
        <label for="change-current-password">Password saat ini</label>
        <div class="auth-password-wrap">
          <input id="change-current-password" class="form-control" type="password" name="currentPassword"
            autocomplete="current-password" minlength="8" maxlength="128" required>
          <button type="button" class="auth-password-toggle" aria-label="Tampilkan password" aria-pressed="false">
            <svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#eye" /></svg>
          </button>
        </div>
      </div>
      <div class="workspace-field">
        <label for="change-new-password">Password baru</label>
        <div class="auth-password-wrap">
          <input id="change-new-password" class="form-control" type="password" name="newPassword"
            autocomplete="new-password" minlength="8" maxlength="128" required>
          <button type="button" class="auth-password-toggle" aria-label="Tampilkan password" aria-pressed="false">
            <svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#eye" /></svg>
          </button>
        </div>
      </div>
      <div class="workspace-field">
        <label for="change-confirm-password">Ulangi password baru</label>
        <div class="auth-password-wrap">
          <input id="change-confirm-password" class="form-control" type="password" name="confirmPassword"
            autocomplete="new-password" minlength="8" maxlength="128" required>
          <button type="button" class="auth-password-toggle" aria-label="Tampilkan password" aria-pressed="false">
            <svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#eye" /></svg>
          </button>
        </div>
      </div>
      <p class="workspace-feedback" role="status"></p>
      <div class="workspace-actions">
        <button type="submit" class="btn btn-primary">Simpan password</button>
        ${required ? '<button type="button" class="btn btn-outline" data-password-action="logout">Keluar akun</button>' : ""}
      </div>
    </form>`;
  host.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  if (!required) {
    dialog.querySelector('[data-password-action="close"]').onclick = () => dialog.close();
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  } else {
    dialog.addEventListener("cancel", (event) => event.preventDefault());
  }
  dialog.querySelector('[data-password-action="logout"]')?.addEventListener("click", () => logoutUser());
  const form = dialog.querySelector("form");
  form.querySelectorAll(".auth-password-wrap").forEach((wrap) => {
    wirePasswordToggle(wrap.querySelector("input"), wrap.querySelector(".auth-password-toggle"));
  });
  const feedback = dialog.querySelector(".workspace-feedback");
  const submit = form.querySelector('button[type="submit"]');
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const { currentPassword, newPassword, confirmPassword } = Object.fromEntries(new FormData(form));
    if (newPassword !== confirmPassword) {
      setFeedback(feedback, "Ulangi password baru dengan isian yang sama.", "error");
      return;
    }
    setFeedback(feedback, "");
    submit.disabled = true;
    submit.textContent = "Menyimpan…";
    try {
      await api("me/password", "POST", { currentPassword, newPassword });
      if (required) {
        setFeedback(feedback, "Password baru tersimpan. Memuat ruang Focura…", "success");
        setTimeout(() => window.location.reload(), 700);
        return;
      }
      dialog.close();
      showToast("Password berhasil diubah.", "success");
      onSuccess?.();
    } catch (error) {
      if (!error?.redirecting) setFeedback(feedback, error.message, "error");
    } finally {
      if (submit.isConnected) {
        submit.disabled = false;
        submit.textContent = "Simpan password";
      }
    }
  });
  dialog.showModal();
  form.elements.currentPassword.focus();
  return dialog;
}
