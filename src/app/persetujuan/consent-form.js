"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  getConsentItemsForUser,
  PRIVACY_POLICY_PLACEHOLDER,
} from "../../constants/consent.js";
import { getNextOnboardingStep } from "../../constants/onboarding.js";
import { api, logoutUser } from "../../services/auth.js";

export default function ConsentForm({ user, currentVersion, previousVersion = null }) {
  const items = useMemo(() => getConsentItemsForUser(user), [user]);
  // Tidak boleh ada checkbox yang tercentang sebelumnya.
  const [checked, setChecked] = useState(() =>
    Object.fromEntries(items.map((item) => [item.id, false])),
  );
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const privacyDialogRef = useRef(null);
  const declineDialogRef = useRef(null);
  const firstCheckboxRef = useRef(null);

  useEffect(() => {
    firstCheckboxRef.current?.focus();
  }, []);

  const allRequiredChecked = items
    .filter((item) => item.required)
    .every((item) => checked[item.id] === true);

  function toggleItem(id) {
    if (saving) return;
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
    setError("");
  }

  async function handleAccept(event) {
    event.preventDefault();
    if (!allRequiredChecked || saving) return;
    setSaving(true);
    setError("");
    try {
      const updatedUser = await api("me/consent", "POST", {
        version: currentVersion,
        items: checked,
      });
      const nextStep = getNextOnboardingStep({ ...user, ...updatedUser });
      window.location.replace(nextStep);
    } catch (err) {
      if (err?.redirecting) return;
      setError(err?.message || "Gagal menyimpan persetujuan. Silakan coba lagi.");
      setSaving(false);
    }
  }

  function openPrivacyModal() {
    privacyDialogRef.current?.showModal();
  }

  function closePrivacyModal() {
    privacyDialogRef.current?.close();
  }

  function openDeclineModal() {
    declineDialogRef.current?.showModal();
  }

  function closeDeclineModal() {
    if (loggingOut) return;
    declineDialogRef.current?.close();
  }

  async function confirmDeclineLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logoutUser();
    } catch {
      window.location.replace("/");
    }
  }

  return (
    <div className="consent-page">
      <main className="consent-card" aria-labelledby="consent-heading">
        <div className="consent-hero">
          <div className="consent-topbar">
            <div className="welcome-brand consent-brand">
              <img
                src="/assets/svg/logo-focura.svg"
                alt=""
                width="36"
                height="36"
                className="welcome-logo"
                fetchPriority="high"
              />
              <div>
                <strong>Focura</strong>
                <span>Persetujuan Pengguna</span>
              </div>
            </div>
            <span className="consent-version-tag">Versi {currentVersion}</span>
          </div>
          <h1 id="consent-heading">Persetujuan penggunaan Focura</h1>
          <p className="welcome-lead">
            {user?.role === "bk"
              ? "Sebelum masuk ke ruang konselor, baca dan centang persetujuan di bawah ini terkait pengelolaan akun dan kerahasiaan data peserta didik."
              : user?.role === "admin"
                ? "Sebelum masuk ke ruang Admin, baca dan centang persetujuan di bawah ini terkait kewenangan pengelolaan sistem dan pelindungan data pribadi."
                : "Sebelum masuk ke ruang belajarmu, baca dan centang persetujuan di bawah ini agar kamu tahu data apa yang disimpan serta siapa yang dapat melihatnya."}
          </p>
        </div>

        <form className="consent-body" onSubmit={handleAccept} noValidate>
          {previousVersion && previousVersion !== currentVersion ? (
            <p className="consent-update-notice" role="status">
              Teks persetujuan telah diperbarui dari versi {previousVersion} ke versi {currentVersion}.
              Mohon tinjau dan setujui kembali untuk melanjutkan.
            </p>
          ) : null}

          <fieldset className="consent-fieldset">
            <legend className="visually-hidden">Daftar butir persetujuan penggunaan Focura</legend>
            <ul className="consent-list">
              {items.map((item, index) => {
                const inputId = `consent-item-${item.id}`;
                const descId = `consent-desc-${item.id}`;
                return (
                  <li key={item.id} className="consent-item">
                    <label
                      htmlFor={inputId}
                      className={`consent-option${checked[item.id] ? " is-checked" : ""}`}
                    >
                      <input
                        ref={index === 0 ? firstCheckboxRef : undefined}
                        id={inputId}
                        type="checkbox"
                        checked={Boolean(checked[item.id])}
                        onChange={() => toggleItem(item.id)}
                        aria-describedby={descId}
                        disabled={saving}
                      />
                      <span className="consent-option-copy">
                        <span className="consent-option-head">
                          <strong className="consent-option-title">{item.label}</strong>
                          <span className={`consent-tag ${item.required ? "is-required" : "is-optional"}`}>
                            {item.required ? "Wajib" : "Opsional"}
                          </span>
                        </span>
                        <span id={descId} className="consent-option-desc">
                          {item.description}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>

          <div className="consent-policy-row">
            <button
              type="button"
              className="consent-policy-link"
              onClick={openPrivacyModal}
              disabled={saving}
            >
              Baca kebijakan privasi lengkap
            </button>
          </div>

          {error ? (
            <p className="workspace-feedback consent-feedback" role="alert" data-tone="error">
              {error}
            </p>
          ) : null}

          <div className="consent-actions">
            <button
              type="button"
              className="btn btn-outline consent-decline"
              onClick={openDeclineModal}
              disabled={saving}
            >
              Tidak Setuju
            </button>
            <button
              type="submit"
              className={`btn btn-primary consent-submit${saving ? " is-loading" : ""}`}
              disabled={!allRequiredChecked || saving}
              aria-busy={saving || undefined}
            >
              <span className="btn-spinner" aria-hidden="true" />
              <span>{saving ? "Menyimpan..." : "Setuju dan Lanjut"}</span>
            </button>
          </div>
        </form>
      </main>

      <dialog
        ref={privacyDialogRef}
        className="workspace-dialog consent-dialog"
        aria-labelledby="privacy-modal-title"
        onClick={(event) => {
          if (event.target === privacyDialogRef.current) closePrivacyModal();
        }}
      >
        <div className="workspace-dialog-heading">
          <h2 id="privacy-modal-title">{PRIVACY_POLICY_PLACEHOLDER.title}</h2>
          <button
            type="button"
            className="workspace-dialog-close"
            onClick={closePrivacyModal}
            aria-label="Tutup kebijakan privasi"
            title="Tutup"
          >
            <svg className="ui-icon" aria-hidden="true">
              <use href="/assets/svg/interface.svg#x-mark" />
            </svg>
          </button>
        </div>
        <p className="consent-draft-banner">{PRIVACY_POLICY_PLACEHOLDER.draftNotice}</p>
        <div className="consent-policy-sections">
          {PRIVACY_POLICY_PLACEHOLDER.sections.map((section) => (
            <section key={section.heading} className="consent-policy-section">
              <h3>{section.heading}</h3>
              <p>{section.body}</p>
            </section>
          ))}
        </div>
        <div className="workspace-actions consent-dialog-actions">
          <a
            href="/privasi"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline"
          >
            Buka halaman penuh
          </a>
          <button type="button" className="btn btn-primary" onClick={closePrivacyModal}>
            Tutup
          </button>
        </div>
      </dialog>

      <dialog
        ref={declineDialogRef}
        className="workspace-dialog consent-dialog"
        role="alertdialog"
        aria-labelledby="decline-modal-title"
        aria-describedby="decline-modal-desc"
        onClick={(event) => {
          if (event.target === declineDialogRef.current) closeDeclineModal();
        }}
      >
        <div className="workspace-dialog-heading">
          <h2 id="decline-modal-title">Persetujuan diperlukan</h2>
          <button
            type="button"
            className="workspace-dialog-close"
            onClick={closeDeclineModal}
            aria-label="Tutup"
            title="Tutup"
            disabled={loggingOut}
          >
            <svg className="ui-icon" aria-hidden="true">
              <use href="/assets/svg/interface.svg#x-mark" />
            </svg>
          </button>
        </div>
        <p id="decline-modal-desc" className="confirm-message">
          Focura tidak dapat digunakan tanpa menyetujui butir wajib. Jika kamu memilih tidak setuju,
          sesi akunmu akan dikeluarkan dan kamu bisa masuk lagi kapan saja bila sudah siap menyetujui.
        </p>
        <div className="workspace-actions consent-dialog-actions">
          <button
            type="button"
            className="btn btn-outline"
            onClick={closeDeclineModal}
            disabled={loggingOut}
          >
            Kembali ke persetujuan
          </button>
          <button
            type="button"
            className="btn btn-danger-solid"
            onClick={confirmDeclineLogout}
            disabled={loggingOut}
          >
            {loggingOut ? "Mengeluarkan..." : "Keluar dari akun"}
          </button>
        </div>
      </dialog>
    </div>
  );
}
