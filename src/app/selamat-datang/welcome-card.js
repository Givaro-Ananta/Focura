"use client";

import { useEffect, useRef, useState } from "react";
import { getNextOnboardingStep } from "../../constants/onboarding.js";
import { api } from "../../services/auth.js";

const BENEFITS = [
  {
    icon: "search-alert",
    title: "Kenali hambatan belajar",
    description: "Petakan situasi yang paling sering memecah fokusmu beserta strategi untuk mengatasinya.",
  },
  {
    icon: "list-todo",
    title: "Atur tugas dan target",
    description: "Susun daftar tugas belajar dan urutkan prioritas harian agar langkah awal lebih terarah.",
  },
  {
    icon: "timer",
    title: "Latihan fokus dengan timer",
    description: "Jalankan sesi belajar terarah untuk satu target tanpa gangguan notifikasi.",
  },
  {
    icon: "notebook-pen",
    title: "Catat refleksi pribadi",
    description: "Simpan catatan pengalaman belajar dan rencana perbaikan yang hanya dapat kamu buka sendiri.",
  },
];

const STAFF_WELCOME = {
  bk: {
    label: "Ruang Guru BK",
    lead: "Pantau progres belajar dan kelola layanan bimbingan untuk siswa di sekolah Anda.",
    benefits: [
      { icon: "list-todo", title: "Kelola peserta didik", description: "Tinjau pendaftaran, kelas, dan permintaan reset password siswa." },
      { icon: "search-alert", title: "Tinjau hasil evaluasi", description: "Lihat hasil angket dan statistik hambatan belajar dari siswa yang memberi izin evaluasi." },
    ],
  },
  admin: {
    label: "Admin Central",
    lead: "Kelola akses Focura dan pantau ringkasan layanan lintas sekolah.",
    benefits: [
      { icon: "list-todo", title: "Kelola sekolah dan kelas", description: "Atur daftar sekolah dan kelas serta penugasan akun Guru BK." },
      { icon: "search-alert", title: "Kelola akses akun", description: "Tinjau pendaftaran Guru BK dan kelola akses akun terdaftar." },
    ],
  },
};

export default function WelcomeCard({ user }) {
  const continueRef = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const displayName = user?.fullName?.trim() || "Kamu";
  const staff = STAFF_WELCOME[user?.role];

  useEffect(() => {
    continueRef.current?.focus();
  }, []);

  async function handleContinue() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const updatedUser = await api("me/welcome", "POST", {});
      const nextStep = getNextOnboardingStep({ ...user, ...updatedUser });
      window.location.replace(nextStep);
    } catch (err) {
      if (err?.redirecting) return;
      setError(err?.message || "Gagal menyimpan status selamat datang. Silakan coba lagi.");
      setSaving(false);
      requestAnimationFrame(() => continueRef.current?.focus());
    }
  }

  return (
    <div className="welcome-page">
      <main className="welcome-card" aria-labelledby="welcome-heading">
        <div className="welcome-hero">
          <div className="welcome-brand">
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
              <span>{staff?.label || "Ruang Fokus Siswa"}</span>
            </div>
          </div>
          <h1 id="welcome-heading">Selamat datang di Focura, {displayName}!</h1>
          <p className="welcome-lead">
            {staff?.lead || "Focura membantumu melatih konsentrasi, menyusun target harian, dan mengevaluasi cara belajar bersama layanan Bimbingan dan Konseling sekolah."}
          </p>
        </div>

        <div className="welcome-body">
          <section className="welcome-section" aria-labelledby="welcome-benefits-heading">
            <h2 id="welcome-benefits-heading" className="welcome-section-title">
              {staff ? "Yang bisa Anda lakukan di Focura" : "Yang bisa kamu lakukan di Focura"}
            </h2>
            <ul className="welcome-benefits">
              {(staff?.benefits || BENEFITS).map((item) => (
                <li key={item.icon} className="welcome-benefit-item">
                  <span className="icon-tile welcome-benefit-icon" aria-hidden="true">
                    <svg className="ui-icon" aria-hidden="true">
                      <use href={`/assets/svg/interface.svg#${item.icon}`} />
                    </svg>
                  </span>
                  <div className="welcome-benefit-copy">
                    <h3 className="welcome-benefit-title">{item.title}</h3>
                    <p className="welcome-benefit-desc">{item.description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {error ? (
            <p className="workspace-feedback welcome-feedback" role="alert" data-tone="error">
              {error}
            </p>
          ) : null}

          <div className="welcome-actions">
            <button
              ref={continueRef}
              type="button"
              className={`btn btn-primary welcome-continue${saving ? " is-loading" : ""}`}
              onClick={handleContinue}
              disabled={saving}
              aria-busy={saving || undefined}
            >
              <span className="btn-spinner" aria-hidden="true" />
              <span>{saving ? "Menyimpan..." : "Lanjut"}</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
