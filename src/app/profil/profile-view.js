"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import TutorialHelpButton from "../../components/tutorial-help-button.js";
import {
  formatStudentClass,
  getMobileBottomNavItems,
  getUserInitials,
} from "../../constants/student-nav.js";
import { openChangePasswordDialog } from "../../modules/auth/password.js";
import { logoutUser } from "../../services/auth.js";
import { subscribeOfflineStatus } from "../../utils/offline.js";
import { setFocusTheme } from "../../utils/focus-theme.js";

const ROLE_CONTEXT = {
  student: { eyebrow: "AKUN SISWA", label: "Siswa" },
  bk: { eyebrow: "AKUN GURU BK", label: "Guru BK" },
  admin: { eyebrow: "AKUN ADMIN", label: "Admin" },
};

export default function ProfileView({ user, kelas, schoolName, activeTimer = null, homePath }) {
  const router = useRouter();
  const isStudent = user.role === "student";
  const [offline, setOffline] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [timerBadge, setTimerBadge] = useState(null);

  useEffect(() => {
    if (!isStudent) return undefined;
    const onPageShow = (event) => {
      if (event.persisted) router.refresh();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [isStudent, router]);

  useEffect(() => {
    const controller = new AbortController();
    subscribeOfflineStatus(setOffline, controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!activeTimer) {
      setTimerBadge(null);
      return undefined;
    }
    const localDeadline = activeTimer.deadline
      ? Date.now() + activeTimer.deadline - activeTimer.serverNow
      : null;
    const compute = (animate = false) => {
      const rem = Math.max(0, localDeadline ? localDeadline - Date.now() : (activeTimer.remainingMs || 0));
      const seconds = Math.ceil(rem / 1000);
      const ready = Boolean(activeTimer.deadline && seconds === 0);
      const time = [Math.floor(seconds / 60), seconds % 60]
        .map((part) => String(part).padStart(2, "0"))
        .join(":");
      const label = ready ? "Waktu habis" : activeTimer.deadline ? "Sedang fokus" : "Fokus dijeda";
      if (isStudent) setFocusTheme(Boolean(activeTimer.deadline && !ready), true, animate);
      setTimerBadge({ label, time });
    };
    compute();
    if (!localDeadline) return undefined;
    const id = setInterval(() => compute(true), 500);
    return () => clearInterval(id);
  }, [activeTimer, isStudent]);

  const canChangePassword = user.role === "student" || user.role === "bk";
  const canOpenTutorial = user.role === "student" || user.role === "bk";
  const roleInfo = ROLE_CONTEXT[user.role] || ROLE_CONTEXT.student;
  const initials = getUserInitials(user.fullName);
  const bottomNavItems = getMobileBottomNavItems();

  function handleChangePassword() {
    setErrorMessage("");
    openChangePasswordDialog({ name: user.fullName });
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setErrorMessage("");
    try {
      await logoutUser();
    } catch (error) {
      if (!error?.redirecting) {
        setErrorMessage(error?.message || "Gagal keluar dari akun. Coba lagi.");
        setLoggingOut(false);
      }
    }
  }

  return (
    <div className={`profile-page${isStudent ? " has-mobile-bottom-nav" : ""}`}>
      <div
        id="mobile-offline-banner"
        className="mobile-offline-banner"
        role="status"
        aria-live="polite"
        hidden={!offline}
      >
        <svg className="ui-icon" aria-hidden="true">
          <use href="/assets/svg/interface.svg#wifi-off" />
        </svg>
        <span>Anda sedang offline</span>
      </div>

      <header className="mobile-header">
        <a href={homePath} className="mobile-header-back" aria-label="Kembali ke Beranda">
          <svg className="ui-icon" aria-hidden="true">
            <use href="/assets/svg/interface.svg#chevron-left" />
          </svg>
        </a>
        <div className="mobile-header-titles">
          <span className="mobile-header-eyebrow">{roleInfo.eyebrow}</span>
          <strong className="mobile-header-title">Profil</strong>
        </div>
        <div className="mobile-header-right">
          <TutorialHelpButton
            href="/tutorial?sumber=sidebar&kembali=%2Fprofil"
            hidden={!canOpenTutorial}
          />
        </div>
      </header>

      <main className="profile-shell">
        <div className="profile-desktop-bar">
          <a href={homePath} className="profile-desktop-back">
            <svg className="ui-icon" aria-hidden="true">
              <use href="/assets/svg/interface.svg#arrow-left" />
            </svg>
            <span>Kembali ke Beranda</span>
          </a>
        </div>

        <section className="card profile-hero-card" aria-labelledby="profile-heading">
          <div className="profile-avatar-ring" aria-hidden="true">
            <span className="profile-avatar-initials">{initials}</span>
          </div>
          <p className="profile-role-pill">{roleInfo.label}</p>
          <h1 id="profile-heading" className="profile-name">
            {user.fullName}
          </h1>
          {schoolName ? <p className="profile-school">{schoolName}</p> : null}

          <dl className="profile-meta-grid">
            {isStudent ? (
              <>
                <div className="profile-meta-item">
                  <dt>NIS</dt>
                  <dd>{user.nis || "Belum diisi"}</dd>
                </div>
                <div className="profile-meta-item">
                  <dt>Kelas</dt>
                  <dd>{formatStudentClass(kelas)}</dd>
                </div>
              </>
            ) : user.role === "bk" ? (
              <>
                <div className="profile-meta-item">
                  <dt>NIP</dt>
                  <dd>{user.nip || "Belum diisi"}</dd>
                </div>
                <div className="profile-meta-item">
                  <dt>Sekolah</dt>
                  <dd>{schoolName || "Belum ditentukan"}</dd>
                </div>
              </>
            ) : (
              <div className="profile-meta-item">
                <dt>Email</dt>
                <dd>{user.email || "-"}</dd>
              </div>
            )}
          </dl>
        </section>

        <section className="card profile-menu-card" aria-labelledby="profile-menu-heading">
          <h2 id="profile-menu-heading" className="profile-section-title">
            Akun &amp; Panduan
          </h2>
          <ul className="profile-menu-list">
            {canChangePassword ? (
              <li>
                <button
                  type="button"
                  id="btn-profile-password"
                  className="profile-menu-row"
                  onClick={handleChangePassword}
                >
                  <span className="profile-menu-icon" aria-hidden="true">
                    <svg className="ui-icon">
                      <use href="/assets/svg/interface.svg#key" />
                    </svg>
                  </span>
                  <span className="profile-menu-copy">
                    <strong>Ubah Password</strong>
                    <span>Perbarui kata sandi akun Focura milikmu.</span>
                  </span>
                  <svg className="ui-icon profile-menu-chevron" aria-hidden="true">
                    <use href="/assets/svg/interface.svg#chevron-right" />
                  </svg>
                </button>
              </li>
            ) : null}

            {canOpenTutorial ? (
              <li>
                <a
                  id="btn-profile-tutorial"
                  href="/tutorial?sumber=sidebar&amp;kembali=%2Fprofil"
                  className="profile-menu-row"
                >
                  <span className="profile-menu-icon" aria-hidden="true">
                    <svg className="ui-icon">
                      <use href="/assets/svg/interface.svg#help" />
                    </svg>
                  </span>
                  <span className="profile-menu-copy">
                    <strong>Lihat Tutorial</strong>
                    <span>Ulangi panduan interaktif fitur Focura kapan saja.</span>
                  </span>
                  <svg className="ui-icon profile-menu-chevron" aria-hidden="true">
                    <use href="/assets/svg/interface.svg#chevron-right" />
                  </svg>
                </a>
              </li>
            ) : null}

            <li>
              <a
                id="btn-profile-consent"
                href="/persetujuan?riwayat=1&amp;kembali=%2Fprofil"
                className="profile-menu-row"
              >
                <span className="profile-menu-icon" aria-hidden="true">
                  <svg className="ui-icon">
                    <use href="/assets/svg/interface.svg#shield-check" />
                  </svg>
                </span>
                <span className="profile-menu-copy">
                  <strong>Persetujuan Saya</strong>
                  <span>Lihat rincian dan tanggal persetujuan yang sudah diberikan.</span>
                </span>
                <svg className="ui-icon profile-menu-chevron" aria-hidden="true">
                  <use href="/assets/svg/interface.svg#chevron-right" />
                </svg>
              </a>
            </li>
          </ul>
        </section>

        {errorMessage ? (
          <p className="workspace-feedback is-error profile-feedback" role="alert">
            {errorMessage}
          </p>
        ) : null}

        <div className="profile-logout-wrap">
          <button
            type="button"
            id="btn-profile-logout"
            className="btn btn-outline btn-block profile-logout-btn"
            onClick={handleLogout}
            disabled={loggingOut}
          >
            {loggingOut ? "Keluar dari akun..." : "Keluar Akun"}
          </button>
        </div>
      </main>

      {isStudent && timerBadge ? (
        <a
          id="profile-focus-island"
          href="/#fokus"
          className="mobile-focus-mini"
          aria-label={`${timerBadge.label} ${timerBadge.time}. Ketuk untuk membuka timer fokus.`}
        >
          <svg className="ui-icon" aria-hidden="true">
            <use href="/assets/svg/interface.svg#timer" />
          </svg>
          <span>{timerBadge.label}</span>
          <strong>{timerBadge.time}</strong>
        </a>
      ) : null}

      {isStudent ? (
        <nav className="mobile-bottom-nav" aria-label="Navigasi utama mobile">
          <ul className="mobile-bottom-list">
            {bottomNavItems.map((item) => {
              const active = item.id === "profil";
              return (
                <li
                  key={item.id}
                  className={`mobile-bottom-slot${item.isPrimaryAction ? " is-primary-slot" : ""}`}
                >
                  <a
                    href={item.href}
                    className={`mobile-bottom-item${active ? " is-active" : ""}${item.isPrimaryAction ? " is-primary-action" : ""}`}
                    aria-current={active ? "page" : undefined}
                    data-mobile-nav={item.id}
                    data-tour={item.id === "profil" ? "mobile-nav-profil" : undefined}
                  >
                    <span className="mobile-bottom-icon" aria-hidden="true">
                      <svg className="ui-icon">
                        <use href={`/assets/svg/interface.svg#${item.icon}`} />
                      </svg>
                    </span>
                    <span className="mobile-bottom-label">{item.shortLabel}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
