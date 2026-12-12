import { getConsentItemsForUser } from "../../constants/consent.js";
import { JAKARTA } from "../../constants/learning-rules.js";

function formatDate(iso) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", {
    timeZone: JAKARTA,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }) + " WIB";
}

export default function ConsentHistory({ user, consents = [], returnTo = "/" }) {
  return (
    <div className="consent-page">
      <main className="consent-card" aria-labelledby="consent-history-heading">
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
                <span>Riwayat Persetujuan</span>
              </div>
            </div>
            <a href={returnTo} className="btn tutorial-skip consent-back-btn">
              Kembali
            </a>
          </div>
          <h1 id="consent-history-heading">Persetujuan yang telah diberikan</h1>
          <p className="welcome-lead">
            Catatan persetujuan penggunaan Focura atas nama {user?.fullName || "Pengguna"}.
          </p>
        </div>

        <div className="consent-body">
          {consents.length ? (
            <div className="consent-history-list">
              {consents.map((record) => (
                <section key={`${record.consent_version}-${record.accepted_at}`} className="consent-history-card">
                  <div className="consent-history-head">
                    <h2>Versi {record.consent_version}</h2>
                    <time dateTime={record.accepted_at}>{formatDate(record.accepted_at)}</time>
                  </div>
                  <ul className="consent-history-items">
                    {Object.entries(record.consent_items || {}).map(([id, accepted]) => {
                      const info = getConsentItemsForUser({ role: record.user_role || user?.role }).find((item) => item.id === id);
                      return (
                        <li key={id} className="consent-history-row">
                          <span>{info?.label || id}</span>
                          <span className={`consent-status ${accepted ? "is-accepted" : "is-declined"}`}>
                            {accepted ? "Disetujui" : "Tidak dipilih"}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <p className="consent-option-desc">Belum ada catatan persetujuan yang tersimpan.</p>
          )}

          <div className="consent-actions consent-history-actions">
            <a href="/privasi" className="btn btn-outline">
              Kebijakan Privasi
            </a>
            <a href={returnTo} className="btn btn-primary">
              Kembali ke Focura
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
