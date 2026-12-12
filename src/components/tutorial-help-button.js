/**
 * Komponen tombol bantuan tutorial ("?") bersama untuk slot kanan header mobile.
 * Dipakai oleh halaman React (/profil) dan ruang siswa (index.html / app.js)
 * agar markup, atribut aksesibilitas, dan penanda tur selalu konsisten.
 */

export const TUTORIAL_HELP_BUTTON = {
  id: "mobile-header-help",
  ariaLabel: "Buka tutorial",
  dataTour: "help-button",
  className: "mobile-header-help",
  circleClassName: "mobile-header-help-circle",
};

export function renderTutorialHelpButtonMarkup({ hidden = false } = {}) {
  const hiddenAttr = hidden ? " hidden" : "";
  return `<button id="${TUTORIAL_HELP_BUTTON.id}" type="button" class="${TUTORIAL_HELP_BUTTON.className}" aria-label="${TUTORIAL_HELP_BUTTON.ariaLabel}" data-tour="${TUTORIAL_HELP_BUTTON.dataTour}"${hiddenAttr}><span class="${TUTORIAL_HELP_BUTTON.circleClassName}" aria-hidden="true"><svg class="ui-icon"><use href="/assets/svg/interface.svg#help" /></svg></span></button>`;
}

export default function TutorialHelpButton({ href, onClick, hidden = false }) {
  if (hidden) return null;

  const icon = (
    <span className={TUTORIAL_HELP_BUTTON.circleClassName} aria-hidden="true">
      <svg className="ui-icon">
        <use href="/assets/svg/interface.svg#help" />
      </svg>
    </span>
  );

  if (href) {
    return (
      <a
        id={TUTORIAL_HELP_BUTTON.id}
        href={href}
        className={TUTORIAL_HELP_BUTTON.className}
        aria-label={TUTORIAL_HELP_BUTTON.ariaLabel}
        data-tour={TUTORIAL_HELP_BUTTON.dataTour}
      >
        {icon}
      </a>
    );
  }

  return (
    <button
      id={TUTORIAL_HELP_BUTTON.id}
      type="button"
      className={TUTORIAL_HELP_BUTTON.className}
      aria-label={TUTORIAL_HELP_BUTTON.ariaLabel}
      data-tour={TUTORIAL_HELP_BUTTON.dataTour}
      onClick={onClick}
    >
      {icon}
    </button>
  );
}
