import { api } from "../../services/auth.js";
import { setupBkPage } from "./bk.js";
import { exportAdminRecapWorkbook } from "../../utils/excel-sync.js";
import { paginate, paginationControls } from "../../utils/pagination.js";
import { APP_CONFIG } from "../../constants/config.js";
import { JAKARTA } from "../../constants/learning-rules.js";
import { confirmDialog, emptyState, escapeHtml, setFeedback, setupMobileMenu, showDialog, showToast } from "../../utils/ui.js";
import { pagePath, WORKSPACES } from "../../constants/workspaces.js";

const roles = { admin: "Admin", bk: "Guru BK", student: "Siswa" };
const accountStatuses = {
  pending: "Menunggu persetujuan",
  rejected: "Pendaftaran ditolak",
  enabled: "Diizinkan",
  disabled: "Dinonaktifkan",
  unlisted: "Email belum diizinkan",
  unprofiled: "Belum ada profil",
};
const schoolOptions = (schools) => schools.map(({ id, name }) => [id, name]);
const pageDetails = {
  ringkasan: ["dashboard", "Pantau sesi Guru BK dan siswa di sekolah yang terdaftar."],
  "guru-bk": ["counselor", "Lihat daftar Guru BK dan aktivitas login per sekolah."],
  siswa: ["graduation-cap", "Pantau status sesi dan progres belajar siswa."],
  sekolah: ["school", "Kelola sekolah dan kelas."],
  akun: ["shield-check", "Tetapkan peran dan izin login untuk akun yang terdaftar."],
  rpl: ["book-guide", "Panduan pelaksanaan layanan bimbingan klasikal menggunakan Focura."],
  "beranda-bk": ["home", "Ringkasan aktivitas pendampingan."],
  pemantauan: ["chart", "Pantau aktivitas belajar, angket kebutuhan awal, dan pemetaan hambatan siswa."],
  materi: ["book", "Kelola materi Google Drive yang tersedia di sekolah penugasan."],
  database: ["document", "Ekspor rekap dan impor hasil angket kebutuhan awal."],
  "pratinjau-siswa": ["monitor", "Coba fitur di ruang siswa."],
};

function icon(name) {
  return `<svg class="ui-icon" aria-hidden="true"><use href="/assets/svg/interface.svg#${name}" /></svg>`;
}

function options(items, selected) {
  return items.map(([value, label]) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`).join("");
}

function table(headers, rows, empty, emptyIcon = "inbox") {
  if (!rows.length) return emptyState(empty, { icon: emptyIcon, className: "dashboard-fill" });
  const columns = headers.map(escapeHtml);
  return `<div class="workspace-table dashboard-fill" tabindex="0" role="region" aria-label="Tabel ${columns[0].toLowerCase()}">
    <table role="table"><thead role="rowgroup"><tr role="row">
      ${columns.map((column) => `<th scope="col" role="columnheader">${column}</th>`).join("")}
    </tr></thead><tbody role="rowgroup">
      ${rows.map((cells) => `<tr role="row">${cells.map((cell, index) => `<td role="cell">
        ${index ? `<span class="workspace-cell-label" aria-hidden="true">${columns[index]}</span>` : ""}
        <div>${cell}</div>
      </td>`).join("")}</tr>`).join("")}
    </tbody></table></div>`;
}

function iconAction(action, iconName, label, { id = "", destructive = false, attrs = "" } = {}) {
  return `<button type="button" class="icon-action-btn${destructive ? " is-destructive" : ""}" data-action="${action}" data-id="${escapeHtml(id)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"${attrs}>${icon(iconName)}</button>`;
}

function identity(name, description) {
  return `<strong>${escapeHtml(name)}</strong>${description ? `<span class="workspace-meta">${escapeHtml(description)}</span>` : ""}`;
}

function sessionStatus(account, allowRevoke = true) {
  const lastLogin = account.lastLoginAt ? new Date(account.lastLoginAt).toLocaleString("id-ID", { timeZone: JAKARTA }) : "Belum pernah login";
  return `<span class="session-status${account.active ? " is-active" : ""}">${account.active ? "Sedang login" : "Tidak aktif"}</span>
    <span class="workspace-meta">${escapeHtml(lastLogin)}</span>
    ${account.active && allowRevoke ? `<button type="button" class="btn btn-outline workspace-destructive session-revoke-btn" data-action="revoke-sessions" data-id="${escapeHtml(account.id)}">Akhiri sesi aktif</button>` : ""}`;
}

function resetRequestedLabel(account) {
  return account.resetRequestedAt
    ? `<span class="account-badge is-pending">Diminta</span><span class="workspace-meta">${escapeHtml(new Date(account.resetRequestedAt).toLocaleString("id-ID", { timeZone: JAKARTA }))}</span>`
    : '<span class="workspace-meta">Siap direset</span>';
}

function passwordCell(account) {
  return `<div class="workspace-actions password-cell">${resetRequestedLabel(account)}
    ${iconAction("reset-password", "key", `Reset password ${account.fullName}`, { id: account.id })}</div>`;
}

function showTemporaryPassword(name, password) {
  const dialog = showDialog(document.getElementById("monitor-content"), "Password sementara", `
    <p class="password-dialog-lead">Sampaikan password sementara ini kepada <strong>${escapeHtml(name)}</strong>.
      Password hanya ditampilkan sekali dan wajib diganti saat pengguna masuk.</p>
    <div class="temporary-password"><code>${escapeHtml(password)}</code>
      <button type="button" class="btn btn-outline" data-copy-password>Salin</button></div>
    <p class="auth-dialog-note">Minta pengguna segera masuk dan membuat password baru. Jangan bagikan password melalui
      grup atau pesan publik.</p>`);
  const button = dialog.querySelector("[data-copy-password]");
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(password);
      button.textContent = "Tersalin";
      showToast("Password sementara disalin.", "success");
    } catch {
      button.textContent = "Salin manual";
    }
  };
}

function registrationPanel(registrations = []) {
  if (!registrations.length) return "";
  const teacher = registrations[0]?.role === "bk";
  return `<section class="workspace-section registration-panel">
    <div class="workspace-section-heading">
      <h2>Pendaftaran menunggu persetujuan</h2>
      <p>Tinjau nama, ${teacher ? "NIP, dan sekolah" : "NIS, dan kelas"} sebelum membuka akses.</p>
    </div>
    ${table(["Pendaftar", "NIS/NIP", "Sekolah dan kelas", "Aksi"], registrations.map((entry) => [
      identity(entry.fullName, entry.role === "bk" ? "Guru BK" : "Siswa"),
      escapeHtml(entry.role === "student" ? entry.nis || "Belum diisi" : entry.nip || "Belum diisi"),
      identity(entry.role === "student" ? entry.kelas : entry.school, entry.role === "student" ? entry.school : ""),
      `<div class="workspace-actions">
        <button type="button" class="btn btn-primary" data-action="approve-registration" data-id="${escapeHtml(entry.id)}">Setujui</button>
        <button type="button" class="btn btn-outline" data-action="reject-registration" data-id="${escapeHtml(entry.id)}">Tolak</button>
      </div>`,
    ]), "Tidak ada pendaftaran.", "user-check")}
  </section>`;
}

function overview(stats) {
  const sum = (field) => stats.reduce((total, school) => total + school[field], 0);
  return `<dl class="workspace-stats">
    <div><dt><span class="icon-tile">${icon("school")}</span>Sekolah terdaftar</dt><dd>${stats.length}</dd></div>
    <div><dt><span class="icon-tile">${icon("counselor")}</span>Guru BK sedang login</dt><dd>${sum("activeTeachers")}</dd></div>
    <div><dt><span class="icon-tile">${icon("graduation-cap")}</span>Siswa sedang login</dt><dd>${sum("activeStudents")}</dd></div>
  </dl>
  <section class="workspace-section dashboard-fill">
    <div class="workspace-section-heading"><h2>Aktivitas per sekolah</h2><p>Jumlah akun yang sedang login dari total akun terdaftar.</p></div>
    ${table(["Sekolah", "Guru BK login / terdaftar", "Siswa login / terdaftar", "Siswa"], stats.map((school) => [
    identity(school.name), `${school.activeTeachers} / ${school.teachers}`, `${school.activeStudents} / ${school.students}`,
    `<a class="icon-action-btn" href="/admin/siswa?sekolah=${encodeURIComponent(school.id)}" aria-label="Lihat siswa ${escapeHtml(school.name)}" title="Lihat siswa">${icon("arrow-right")}</a>`,
  ]), "Belum ada sekolah. Tambahkan sekolah melalui menu Sekolah & Kelas.", "school")}
  </section>`;
}

function directoryFilters(data, school, grade, showClass, searchValue = "") {
  const schoolNames = new Map(data.schools.map(({ id, name }) => [id, name]));
  const classChoices = showClass ? data.classes
    .filter((entry) => !school || entry.schoolId === school)
    .sort((a, b) => {
      const bySchool = (schoolNames.get(a.schoolId) || "").localeCompare(schoolNames.get(b.schoolId) || "", "id-ID");
      return bySchool || a.name.localeCompare(b.name, "id-ID", { numeric: true });
    })
    .map(({ id, name, schoolId }) => {
      const schoolName = schoolNames.get(schoolId);
      return [id, !school && schoolName ? `${name} (${schoolName})` : name];
    }) : [];
  return `<div class="workspace-filters">
    ${showClass ? `<label>Cari siswa<input type="search" class="form-control" id="filter-student-search" value="${escapeHtml(searchValue)}" placeholder="Nama, email, atau NIS"></label>` : ""}
    <label for="filter-school">Sekolah<select class="form-control" id="filter-school">${options([["", "Semua sekolah"], ...schoolOptions(data.schools)], school)}</select></label>
    ${showClass ? `<label for="filter-class">Kelas<select class="form-control" id="filter-class">${options([
    ["", "Semua kelas"], ["unassigned", "Belum Memiliki Kelas"],
    ...classChoices,
  ], grade)}</select></label>` : ""}
  </div>`;
}

function schoolDirectory(data) {
  return table(["Sekolah", "Kelas", "Edit"], data.schools.map((school) => {
    const classes = data.classes.filter(({ schoolId }) => schoolId === school.id);
    return [
      identity(school.name),
      escapeHtml(classes.map(({ name }) => name).join(", ") || "Belum ada kelas"),
      iconAction("edit-school", "pencil", `Edit ${school.name}`, { id: school.id }),
    ];
  }), "Belum ada sekolah.", "school");
}

function accountStatus(account) {
  if (account.registrationRejected) return "rejected";
  if (account.registrationPending) return "pending";
  if (!account.enabled) return "disabled";
  return account.role === "admin" && !account.emailAllowed ? "unlisted" : "enabled";
}

function accountBadge(statusKey) {
  return `<span class="account-badge is-${statusKey}">${escapeHtml(accountStatuses[statusKey])}</span>`;
}

function accountFilters(data, role, status, searchValue) {
  return `${data.schools.length ? "" : '<p class="workspace-note">Tambahkan sekolah melalui <a href="/admin/sekolah">Sekolah &amp; Kelas</a> untuk membuat atau menyetujui akun Guru BK dan siswa.</p>'}
    <div class="workspace-filters">
      <label>Cari akun<input type="search" class="form-control" id="filter-account-search" value="${escapeHtml(searchValue)}" placeholder="Nama, NIS, NIP, atau email"></label>
      <label>Peran<select class="form-control" id="filter-account-role">${options([["", "Semua peran"], ...Object.entries(roles)], role)}</select></label>
      <label>Status akun<select class="form-control" id="filter-account-status">${options([["", "Semua status"], ...Object.entries(accountStatuses)], status)}</select></label>
    </div>`;
}

function accountRows(data, role, status, query, currentUserId = "") {
  const needle = query.trim().toLocaleLowerCase("id-ID");
  const matchesQuery = (...fields) => !needle || fields.some((value) => String(value ?? "").toLocaleLowerCase("id-ID").includes(needle));
  const deleteAction = (email, id) => data.protectedEmails?.includes(email) ? ""
    : iconAction("delete-account", "trash", `Hapus akun ${email || id}`, {
      id, destructive: true, attrs: ` data-email="${escapeHtml(email)}"`,
    });
  const accountDetail = (account) => {
    if (account.role === "admin") return account.email;
    const identifier = account.role === "student"
      ? (account.nis ? `NIS ${account.nis}` : "NIS belum diisi")
      : (account.nip ? `NIP ${account.nip}` : "NIP belum diisi");
    return [identifier, account.email].filter(Boolean).join(", ");
  };
  const rows = data.accounts
    .filter((account) => (!role || account.role === role) && (!status || accountStatus(account) === status) &&
      matchesQuery(account.fullName, account.email, account.nis, account.nip))
    .sort((a, b) => Number(Boolean(b.registrationPending)) - Number(Boolean(a.registrationPending)))
    .map((account) => {
      const statusKey = accountStatus(account);
      const canReset = account.role !== "admin" && account.enabled && !account.registrationPending && !account.registrationRejected;
      return [
        identity(account.fullName, accountDetail(account)), escapeHtml(roles[account.role]),
        accountBadge(statusKey),
        `<div class="workspace-actions">${iconAction("edit-account", account.registrationPending ? "user-check" : "pencil",
          account.registrationPending ? `Tinjau pendaftaran ${account.fullName}` : `Edit akun ${account.fullName}`, { id: account.email || account.id })}
          ${account.active && account.id !== currentUserId ? iconAction("revoke-sessions", "unlink", `Akhiri sesi aktif ${account.fullName}`, { id: account.id, destructive: true }) : ""}
          ${canReset ? iconAction("reset-password", "key", `Reset password ${account.fullName}`, { id: account.id }) : ""}
          ${deleteAction(account.email, account.id)}</div>`,
      ];
    });
  if (!role && (!status || status === "unprofiled")) {
    for (const email of data.pendingEmails) {
      if (matchesQuery(email)) {
        rows.push([
          identity(email), "—", accountBadge("unprofiled"),
          `<div class="workspace-actions">${iconAction("edit-account", "user-plus", `Buat profil ${email}`, { id: email })}
            ${deleteAction(email)}</div>`,
        ]);
      }
    }
  }
  const total = data.accounts.length + data.pendingEmails.length;
  const empty = role || status || needle ? "Tidak ada akun yang cocok. Ubah pilihan filter untuk melihat akun lain." : "Belum ada akun.";
  return { rows, total, empty };
}

function accountForm(data, reference) {
  const selected = data.accounts.find((account) => account.email === reference || account.id === reference);
  const address = selected?.email || (!selected && reference?.includes("@") ? reference : "");
  const pending = selected?.registrationPending;
  const rejected = selected?.registrationRejected;
  const reviewing = pending || rejected;
  const roleChoices = reviewing ? [[selected.role, roles[selected.role]]] : [["", "Pilih peran"], ...Object.entries(roles)];
  return `<form data-operation="account" data-id="${escapeHtml(selected?.id)}" class="workspace-form">
    ${rejected ? "<p>Pendaftaran ini ditolak. Untuk menyetujuinya, pilih sekolah penugasan lalu simpan.</p>"
    : pending ? "<p>Tinjau data pendaftar lalu setujui untuk membuka akses masuk.</p>" : ""}
    <label>Nama<input class="form-control" name="fullName" required maxlength="120" value="${escapeHtml(selected?.fullName)}"></label>
    <label>Peran<select class="form-control" name="role" required>${options(roleChoices, selected?.role || (reference ? "student" : ""))}</select></label>
    <label data-account-email>Email Google Admin<input class="form-control" type="email" name="email" maxlength="254"
      value="${escapeHtml(address)}"${selected?.email ? " readonly" : ""}></label>
    <p class="workspace-meta" data-admin-email-note hidden>Tambahkan email admin ke daftar izin di spreadsheet sebelum menyimpan akun.</p>
    <label data-account-school>Sekolah<select class="form-control" name="schoolId">${options([["", "Pilih sekolah"], ...schoolOptions(data.schools)], selected?.schoolId)}</select></label>
    <label data-account-nis>NIS<input class="form-control" name="nis" maxlength="30" value="${escapeHtml(selected?.nis)}"></label>
    <label data-account-nip>NIP<input class="form-control" name="nip" maxlength="30" value="${escapeHtml(selected?.nip)}"></label>
    <p class="workspace-meta" data-account-identifier-note>Siswa dan Guru BK masuk dengan NIS/NIP dan password. Isian identitas boleh dikosongkan agar pendaftar mengisinya sendiri.</p>
    ${reviewing ? '<input type="hidden" name="enabled" value="on">' : `<label class="workspace-check"><input type="checkbox" name="enabled" ${selected?.enabled !== false ? "checked" : ""}> Izinkan login</label>`}
    ${rejected ? '<input type="hidden" name="approveRejected" value="on">' : ""}
    <div class="workspace-actions">
      <button type="submit" class="btn btn-primary">${reviewing ? "Setujui pendaftaran" : "Simpan akun"}</button>
      ${pending ? '<button type="button" class="btn btn-outline workspace-destructive" data-action="reject-registration">Tolak pendaftaran</button>' : ""}
    </div>
  </form>`;
}

function accountFields(form) {
  const role = form.elements.role.value;
  const requiresSchool = role === "student" || role === "bk";
  const isAdmin = role === "admin";
  form.querySelector("[data-account-school]").hidden = !requiresSchool;
  form.elements.schoolId.required = requiresSchool;
  form.querySelector("[data-account-nis]").hidden = role !== "student";
  form.querySelector("[data-account-nip]").hidden = role !== "bk";
  form.querySelector("[data-account-email]").hidden = !isAdmin;
  form.elements.email.required = isAdmin;
  form.querySelector("[data-admin-email-note]").hidden = !isAdmin;
  form.querySelector("[data-account-identifier-note]").hidden = isAdmin;
}

function addSchoolOrClassFields(form) {
  const addClass = form.elements.kind.value === "class";
  form.querySelector("[data-add-school]").hidden = addClass;
  form.querySelector("[data-add-class]").hidden = !addClass;
  form.elements.schoolName.required = !addClass;
  form.elements.schoolId.required = addClass;
  form.elements.className.required = addClass;
}

function renderAdminNav(pages, section, workspacePath) {
  const navLink = (href, iconName, label, active = false) =>
    `<a href="${escapeHtml(href)}"${active ? ' aria-current="page"' : ""}>${icon(iconName)}${escapeHtml(label)}</a>`;
  const pageItem = (slug) => ({
    href: workspacePath(slug),
    icon: pageDetails[slug || "ringkasan"][0],
    label: pages[slug],
    active: slug === section,
  });
  const pageLink = (slug) => {
    const item = pageItem(slug);
    return navLink(item.href, item.icon, item.label, item.active);
  };
  const navGroup = (id, iconName, label, items) => {
    const hasActive = items.some((item) => item.active);
    let saved = null;
    try { saved = sessionStorage.getItem(`focura-nav:${id}`); } catch { }
    const open = hasActive || saved === "open";
    return `<details class="workspace-nav-group" data-nav-group="${id}"${open ? " open" : ""}>
      <summary class="workspace-nav-parent">
        ${icon(iconName)}<span>${escapeHtml(label)}</span>
        <span class="workspace-nav-chevron" aria-hidden="true">${icon("chevron-down")}</span>
      </summary>
      <div class="workspace-nav-children">
        ${items.map((item) => navLink(item.href, item.icon, item.label, item.active)).join("")}
      </div>
    </details>`;
  };
  return [
    pageLink(""),
    navGroup("pengguna", "users", "Pengguna & Akun", [
      pageItem("akun"),
      pageItem("guru-bk"),
      pageItem("siswa"),
    ]),
    navGroup("ruang", "eye", "Pratinjau Ruang", [
      { href: "/bk", icon: "presentation", label: "Ruang Guru BK", active: false },
      pageItem("pratinjau-siswa"),
    ]),
    `<div class="workspace-nav-standalone">${pageLink("sekolah")}${pageLink("rpl")}</div>`,
  ].join("");
}

export async function setupMonitor(user, workspace, section, renderRPLSection) {
  const { pages, name } = WORKSPACES[workspace];
  const central = workspace === "admin";
  const shell = document.getElementById("admin-app-view");
  const content = document.getElementById("monitor-content");
  const feedback = document.getElementById("monitor-feedback");
  const actions = document.getElementById("monitor-actions");
  const nav = document.getElementById("monitor-nav");
  setupMobileMenu(document.getElementById("monitor-menu-toggle"));
  const centralInBk = user.role === "admin" && workspace === "bk";
  document.getElementById("bk-preview-exit").hidden = !centralInBk;
  const schoolQuery = new URLSearchParams(window.location.search).get("sekolah") || "";
  const bkSchoolQuery = centralInBk && schoolQuery ? `?sekolah=${encodeURIComponent(schoolQuery)}` : "";
  const workspacePath = (slug) => pagePath(workspace, slug) + bkSchoolQuery;
  const bkApi = (path, method, body) => api(path + (centralInBk ? `?school=${encodeURIComponent(schoolQuery)}` : ""), method, body);
  const defaultPage = central ? "ringkasan" : "beranda-bk";
  document.getElementById("monitor-role").textContent = name;
  document.getElementById("monitor-title").textContent = pages[section];
  document.getElementById("monitor-description").textContent = pageDetails[section || defaultPage][1];
  document.getElementById("admin-name-label").textContent = user.fullName;
  if (central) {
    nav.innerHTML = renderAdminNav(pages, section, workspacePath);
    nav.querySelectorAll("details[data-nav-group]").forEach((group) => {
      group.addEventListener("toggle", () => {
        try {
          sessionStorage.setItem(`focura-nav:${group.dataset.navGroup}`, group.open ? "open" : "closed");
        } catch { }
      });
    });
  } else {
    nav.innerHTML = Object.entries(pages).map(([slug, label]) =>
      `<a href="${escapeHtml(workspacePath(slug))}"${slug === section ? ' aria-current="page"' : ""}>${icon(pageDetails[slug || defaultPage][0])}${escapeHtml(label)}</a>`).join("");
  }

  const home = document.getElementById("monitor-home");
  home.hidden = !section;
  home.href = workspacePath("");

  if (centralInBk) {
    const { schools } = await api("central/views/sekolah");
    const context = document.getElementById("monitor-context");
    const selectedSchool = schools.find(({ id }) => id === schoolQuery);
    const schoolPath = (id) => pagePath(workspace, section) + (id ? `?sekolah=${encodeURIComponent(id)}` : "");
    context.innerHTML = `<div class="workspace-context-banner">
      <div class="workspace-filters"><label class="workspace-school-picker">Sekolah untuk ruang Guru BK
        <select class="form-control">${options([["", selectedSchool ? "Hapus pilihan sekolah" : "Pilih sekolah"], ...schoolOptions(schools)], selectedSchool?.id || "")}</select>
      </label></div>
      ${selectedSchool ? `<p class="workspace-meta">Menampilkan ruang kerja Guru BK untuk <strong>${escapeHtml(selectedSchool.name)}</strong>.</p>` : ""}
    </div>`;
    context.querySelector("select").onchange = ({ target }) => window.location.assign(schoolPath(target.value));
    if (section !== "rpl" && !selectedSchool) {
      content.innerHTML = schools.length
        ? emptyState("Pilih sekolah untuk membuka data dan fitur Guru BK.", { icon: "school", className: "dashboard-fill" })
        : emptyState('Tambahkan sekolah melalui menu <a href="/admin/sekolah">Sekolah &amp; Kelas</a>.', { icon: "school", html: true, className: "dashboard-fill" });
      return;
    }
  }

  if (section === "rpl") {
    actions.innerHTML = `<a href="${escapeHtml(APP_CONFIG.consultationFormUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Formulir konsultasi</a>`;
    renderRPLSection("monitor-content");
    return;
  }
  if (!central && section !== "siswa") {
    await setupBkPage(section, { content, feedback, actions, bkApi, workspacePath });
    return;
  }

  const endpoint = central ? "central/views/" + (section || "ringkasan") : "bk/students";
  const requestDirectory = central ? api : bkApi;
  const studentsView = section === "siswa";
  const filters = new URLSearchParams(window.location.search);
  let school = filters.get("sekolah") || "";
  let grade = filters.get("kelas") || "";
  let search = "";
  let teacherSearch = "";
  let accountSearch = "";
  let accountRole = "";
  let accountState = "";
  let page = 1;
  let data;
  let busy = false;
  const matchesSchool = (row) => !central || !school || row.schoolId === school;
  const matchesClass = (student) => !grade || (data.classes.some((entry) =>
    entry.id === student.classId && entry.schoolId === student.schoolId) ? student.classId : "unassigned") === grade;
  const matchesQuery = (query, ...fields) => {
    const needle = query.trim().toLocaleLowerCase("id-ID");
    return !needle || fields.some((value) => String(value ?? "").toLocaleLowerCase("id-ID").includes(needle));
  };
  const matchesSearch = (student) => matchesQuery(search, student.fullName, student.email, student.nis);
  const matchesTeacherSearch = (teacher) => matchesQuery(teacherSearch, teacher.fullName, teacher.email, teacher.nip);

  actions.innerHTML = `<button type="button" class="icon-action-btn" data-action="refresh" aria-label="Muat ulang" title="Muat ulang">${icon("refresh")}</button>
    ${studentsView ? `<button type="button" class="btn btn-outline" data-action="export">${icon("download")}Ekspor</button>` : ""}
    ${section === "akun" ? `<button type="button" class="btn btn-primary btn-accent" data-action="add-account">${icon("plus")}Tambah</button>` : ""}
    ${section === "sekolah" ? `<button type="button" class="btn btn-primary btn-accent" data-action="add-school-or-class">${icon("plus")}Tambah</button>` : ""}`;

  function setCount(shown, total, noun, start = 0) {
    const countEl = document.getElementById("directory-count");
    const visible = start && shown ? `${start + 1}–${start + shown}` : shown;
    if (countEl) countEl.textContent = total ? `Menampilkan ${visible} dari ${total} ${noun}.` : "";
  }

  function renderStudentRows() {
    const result = paginate(data.students.filter(matchesSchool).filter(matchesClass).filter(matchesSearch), page);
    page = result.page;
    const { rows: students, start } = result;
    setCount(students.length, data.students.length, central ? "siswa" : "peserta didik", start);
    const markup = central
      ? table(["Siswa", "Sekolah dan kelas", "Status sesi", "Progres", "Password", "Edit"],
        students.map((student) => [
          identity(student.fullName, [student.nis ? `NIS ${student.nis}` : "", student.email].filter(Boolean).join(", ")),
          identity(student.kelas, student.school),
          sessionStatus(student),
          `${student.focusCount} sesi, ${student.reflectionCount} refleksi<span class="workspace-meta">${student.rplCount}/4 indikator RPL</span>`,
          passwordCell(student),
          iconAction("edit-class", "pencil", `Ubah kelas ${student.fullName}`, { id: student.id }),
        ]), "Tidak ada siswa dalam daftar ini.", "graduation-cap")
      : table(["Peserta didik", "Kelas", "Aktivitas RPL", "Sesi fokus", "Privasi refleksi", "Status sesi", "Password", "Edit"], students.map((student) => [
        identity(student.fullName, student.email),
        identity(student.kelas, student.nis ? `NIS ${student.nis}` : "NIS belum diisi"),
        identity(`${student.rplCount}/4`, student.rplCount >= 3 ? "Tercapai" : "Perlu pendampingan"),
        escapeHtml(student.focusCount),
        identity("Isi privat", `${student.reflectionCount} catatan`),
        sessionStatus(student),
        passwordCell(student),
        iconAction("edit-student", "pencil", `Ubah NIS dan kelas ${student.fullName}`, { id: student.id }),
      ]), "Tidak ada peserta didik yang cocok.", "graduation-cap");
    document.getElementById("directory-results").innerHTML = markup;
    document.getElementById("directory-pagination").innerHTML = paginationControls(result, "daftar siswa");
  }

  function renderTeacherRows() {
    const teachers = data.teachers.filter(matchesSchool).filter(matchesTeacherSearch);
    setCount(teachers.length, data.teachers.length, "Guru BK");
    document.getElementById("directory-results").innerHTML = table(["Guru BK", "Sekolah", "Status sesi", "Password"],
      teachers.map((teacher) => [identity(teacher.fullName,
        [teacher.nip ? `NIP ${teacher.nip}` : "", teacher.email].filter(Boolean).join(", ")),
        escapeHtml(teacher.school), sessionStatus(teacher), passwordCell(teacher)]),
      "Tidak ada guru BK dalam daftar ini.", "counselor");
  }

  function renderAccountRows() {
    const { rows, total, empty } = accountRows(data, accountRole, accountState, accountSearch, user.id);
    const result = paginate(rows, page);
    page = result.page;
    setCount(result.rows.length, total, "akun", result.start);
    document.getElementById("directory-results").innerHTML = table(["Akun", "Peran", "Status akun", "Aksi"], result.rows, empty, "shield-check");
    document.getElementById("directory-pagination").innerHTML = paginationControls(result, "daftar akun");
  }

  function render() {
    if (studentsView) {
      content.innerHTML = `${registrationPanel(data.registrations)}${central ? directoryFilters(data, school, grade, true, search) : `
        <p class="workspace-note">${escapeHtml(data.schools[0]?.name)}: Ketercapaian RPL minimal 3 dari 4 aktivitas.</p>
        <div class="workspace-filters">
          <label>Cari peserta didik<input type="search" class="form-control" id="filter-student-search" value="${escapeHtml(search)}" placeholder="Nama, email, atau NIS"></label>
          <label>Kelas<select class="form-control" id="filter-class">${options([["", "Semua kelas"], ["unassigned", "Belum Memiliki Kelas"],
      ...data.classes.map(({ id, name }) => [id, name])], grade)}</select></label>
        </div>`}<p id="directory-count" class="workspace-meta directory-count"></p><div id="directory-results" class="dashboard-panel" data-tour="bk-siswa-table"></div><div id="directory-pagination"></div>`;
      renderStudentRows();
    } else if (section === "guru-bk") {
      content.innerHTML = `${registrationPanel(data.registrations)}<div class="workspace-filters">
        <label>Cari Guru BK<input type="search" class="form-control" id="filter-teacher-search" value="${escapeHtml(teacherSearch)}" placeholder="Nama, NIP, atau email"></label>
        <label for="filter-school">Sekolah<select class="form-control" id="filter-school">${options([["", "Semua sekolah"], ...schoolOptions(data.schools)], school)}</select></label>
      </div><p id="directory-count" class="workspace-meta directory-count"></p><div id="directory-results" class="dashboard-panel"></div>`;
      renderTeacherRows();
    } else if (section === "sekolah") {
      content.innerHTML = schoolDirectory(data);
    } else if (section === "akun") {
      content.innerHTML = `${accountFilters(data, accountRole, accountState, accountSearch)}<p id="directory-count" class="workspace-meta directory-count"></p><div id="directory-results" class="dashboard-panel"></div><div id="directory-pagination"></div>`;
      renderAccountRows();
    } else {
      content.innerHTML = overview(data.stats);
    }
  }

  async function refresh(message = "", animate = false) {
    const refreshBtn = actions.querySelector('[data-action="refresh"]');
    const startedAt = Date.now();
    if (refreshBtn) {
      refreshBtn.disabled = true;
      if (animate) refreshBtn.classList.add("is-spinning");
    }
    content.setAttribute("aria-busy", "true");
    try {
      data = await requestDirectory(endpoint);
      render();
      setFeedback(feedback, "");
      if (message) showToast(message, "success");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      if (refreshBtn) {
        refreshBtn.disabled = false;
        if (animate) {
          const wait = Math.max(0, 520 - (Date.now() - startedAt));
          setTimeout(() => refreshBtn.classList.remove("is-spinning"), wait);
        }
      }
      content.removeAttribute("aria-busy");
    }
  }

  async function save(action, dialog, submitter) {
    if (busy) return;
    busy = true;
    const dialogStatus = dialog?.querySelector(".workspace-feedback");
    const originalText = submitter?.textContent;
    if (submitter) {
      submitter.disabled = true;
      submitter.textContent = "Menyimpan…";
    }
    setFeedback(dialogStatus || feedback, "");
    try {
      await action();
      dialog?.close();
      await refresh("Perubahan disimpan.");
    } catch (error) {
      if (dialog?.open && dialogStatus) setFeedback(dialogStatus, error.message, "error");
      else showToast(error.message, "error");
    } finally {
      busy = false;
      if (submitter && submitter.isConnected) {
        submitter.disabled = false;
        submitter.textContent = originalText;
      }
    }
  }

  shell.addEventListener("click", async (event) => {
    const actionButton = event.target.closest("[data-action]");
    if (!actionButton) return;
    const { action, id } = actionButton.dataset;
    if (action === "refresh") {
      await refresh("Data diperbarui.", true);
      return;
    }
    if (!data) return;
    if (action === "export") {
      actionButton.disabled = true;
      try {
        const current = await requestDirectory(central && school ? `${endpoint}?school=${encodeURIComponent(school)}` : endpoint);
        exportAdminRecapWorkbook(current.students.filter(matchesClass).filter(matchesSearch));
        showToast("Workbook rekap berhasil diunduh.", "success");
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        actionButton.disabled = false;
      }
    } else if (action === "add-school-or-class") {
      showDialog(content, "Tambah sekolah atau kelas", `<form class="workspace-form" data-operation="school-or-class">
        <div class="dialog-mode-switch" role="radiogroup" aria-label="Jenis data">
          <label><input type="radio" name="kind" value="school" checked><span>Sekolah</span></label>
          <label><input type="radio" name="kind" value="class"${data.schools.length ? "" : " disabled"}><span>Kelas</span></label>
        </div>
        <label data-add-school>Nama sekolah<input class="form-control" name="schoolName" required maxlength="120"></label>
        <div data-add-class class="workspace-form" hidden>
          <label>Sekolah<select class="form-control" name="schoolId">${options([["", "Pilih sekolah"], ...schoolOptions(data.schools)])}</select></label>
          <label>Nama kelas<input class="form-control" name="className" maxlength="80"></label>
        </div>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </form>`);
      addSchoolOrClassFields(content.querySelector('form[data-operation="school-or-class"]'));
    } else if (action === "edit-school") {
      const selected = data.schools.find((entry) => entry.id === id);
      if (!selected) return;
      const schoolClasses = data.classes.filter((entry) => entry.schoolId === id);
      showDialog(content, "Edit sekolah & kelas", `<form class="workspace-form" data-operation="school-edit" data-id="${escapeHtml(id)}">
        <label>Nama sekolah<input class="form-control" name="name" required maxlength="120" value="${escapeHtml(selected.name)}"></label>
        <div class="school-class-list">
          <span class="school-class-label">Kelas terdaftar</span>
          ${schoolClasses.length
            ? `<ul class="school-class-chips">${schoolClasses.map((entry) => `<li>${escapeHtml(entry.name)}</li>`).join("")}</ul>`
            : '<p class="workspace-meta">Belum ada kelas terdaftar.</p>'}
        </div>
        <label>Tambah kelas baru (opsional)<input class="form-control" name="newClassName" maxlength="80" placeholder="Contoh: XII IPA 1"></label>
        <button type="submit" class="btn btn-primary">Simpan perubahan</button>
      </form>`);
    } else if (action === "approve-registration" || action === "reject-registration") {
      if (busy) return;
      const form = actionButton.form;
      const accountId = id || form?.dataset.id;
      if (!accountId) return;
      if (action === "reject-registration") {
        const accepted = await confirmDialog(content, {
          title: "Tolak pendaftaran",
          message: "Pengajuan akan dihapus dan pendaftar dapat mengajukan ulang. Lanjutkan?",
          confirmLabel: "Tolak pendaftaran",
          destructive: true,
        });
        if (!accepted) return;
      }
      await save(() => api(`staff/registrations/${encodeURIComponent(accountId)}/${action === "approve-registration" ? "approve" : "reject"}`,
        "POST", {}), form?.closest("dialog"), actionButton);
    } else if (action === "reset-password") {
      if (busy) return;
      const account = [...(data.students || []), ...(data.teachers || []), ...(data.accounts || [])]
        .find((entry) => entry.id === id);
      if (!account) return;
      const accepted = await confirmDialog(content, {
        title: "Reset password",
        message: `Buat password sementara untuk ${account.fullName}? Semua sesi login akun ini akan diakhiri.`,
        confirmLabel: "Reset password",
      });
      if (!accepted) return;
      busy = true;
      actionButton.disabled = true;
      try {
        const { temporaryPassword } = await api(`staff/accounts/${encodeURIComponent(id)}/reset-password`, "POST", {});
        await refresh();
        showTemporaryPassword(account.fullName, temporaryPassword);
      } catch (error) {
        showToast(error.message, "error");
      } finally {
        busy = false;
        if (actionButton.isConnected) actionButton.disabled = false;
      }
    } else if (action === "revoke-sessions") {
      if (busy) return;
      const account = [...(data.students || []), ...(data.teachers || []), ...(data.accounts || [])]
        .find((entry) => entry.id === id);
      if (!account) return;
      const accepted = await confirmDialog(content, {
        title: "Akhiri sesi aktif",
        message: `Akhiri sesi login aktif untuk ${account.fullName}? Pengguna akan keluar dari perangkat sebelumnya dan dapat masuk kembali.`,
        confirmLabel: "Akhiri sesi aktif",
        destructive: true,
      });
      if (!accepted) return;
      await save(() => api(`staff/accounts/${encodeURIComponent(id)}/revoke-sessions`, "POST", {}), null, actionButton);
    } else if (action === "add-account" || action === "edit-account") {
      const reviewing = data.accounts.some((account) => (account.email === id || account.id === id) &&
        (account.registrationPending || account.registrationRejected));
      const title = reviewing ? "Tinjau pendaftaran" : id ? "Profil akun" : "Tambah akun";
      showDialog(content, title, accountForm(data, id));
      accountFields(content.querySelector('form[data-operation="account"]'));
    } else if (action === "delete-account") {
      if (busy) return;
      const { email } = actionButton.dataset;
      if (!id) {
        if (await confirmDialog(content, {
          title: "Hapus akun",
          message: `Hapus ${email} dari daftar izin masuk?`,
          confirmLabel: "Hapus akun",
          destructive: true,
        })) {
          await save(() => api(`central/accounts?email=${encodeURIComponent(email)}`, "DELETE"));
        }
        return;
      }
      const targetAccount = (data.accounts || []).find((entry) => entry.id === id);
      const displayTarget = targetAccount?.fullName || email || id;
      const dialog = showDialog(content, "Hapus akun", `
        <form class="workspace-form" data-operation="delete-account" data-id="${escapeHtml(id)}">
          <p>Pilih cakupan penghapusan untuk <strong>${escapeHtml(displayTarget)}</strong>. Aksi ini mencabut seluruh sesi login aktif.</p>
          <fieldset class="workspace-form">
            <legend class="visually-hidden">Pilihan penghapusan data akun</legend>
            <label class="workspace-check">
              <input type="radio" name="deleteMode" value="account-only">
              <span><strong>Hapus akun saja (riwayat belajar tetap tersimpan)</strong><br>
                <small class="workspace-meta">Profil akun dihapus dan akses dicabut, namun catatan tugas, sesi fokus, hambatan, dan refleksi tetap tersimpan.</small></span>
            </label>
            <label class="workspace-check">
              <input type="radio" name="deleteMode" value="with-learning">
              <span><strong>Hapus akun beserta seluruh catatan belajar (permanen)</strong><br>
                <small class="workspace-meta">Profil akun beserta seluruh tugas, sesi fokus, pemetaan hambatan, dan refleksi belajar dihapus permanen. Bukti persetujuan disimpan dengan pengenal pengganti.</small></span>
            </label>
          </fieldset>
          <div class="workspace-actions">
            <button type="button" class="btn btn-outline" data-cancel-delete>Batal</button>
            <button type="submit" class="btn btn-primary workspace-destructive" disabled>Hapus akun</button>
          </div>
        </form>`);
      const deleteForm = dialog.querySelector('form[data-operation="delete-account"]');
      const confirmBtn = deleteForm.querySelector('button[type="submit"]');
      deleteForm.querySelector("[data-cancel-delete]").onclick = () => dialog.close();
      deleteForm.addEventListener("change", () => {
        confirmBtn.disabled = !deleteForm.querySelector('input[name="deleteMode"]:checked');
      });
    } else if (action === "edit-student") {
      const selected = data.students.find((entry) => entry.id === id);
      if (!selected) return;
      const classes = data.classes.filter((entry) => entry.schoolId === selected.schoolId);
      showDialog(content, "Data siswa", `<form class="workspace-form" data-operation="student" data-id="${escapeHtml(id)}">
        <p>${identity(selected.fullName, selected.school)}</p>
        <label>NIS<input class="form-control" name="nis" maxlength="30" value="${escapeHtml(selected.nis)}"></label>
        <label>Kelas<select name="classId" class="form-control">${options([["", "Belum memiliki kelas"], ...schoolOptions(classes)], selected.classId || "")}</select></label>
        <button class="btn btn-primary" type="submit">Simpan</button>
      </form>`);
    } else if (action === "edit-class") {
      const selected = data.students.find((entry) => entry.id === id);
      const classes = data.classes.filter((entry) => entry.schoolId === selected.schoolId);
      showDialog(content, "Ubah kelas", `<form class="workspace-form" data-operation="class" data-id="${escapeHtml(id)}">
        <p>${identity(selected.fullName, selected.school)}</p>
        <label>Kelas<select name="classId" class="form-control" required>${options([["", "Pilih kelas"], ...schoolOptions(classes)], selected.classId)}</select></label>
        <div class="workspace-actions"><button class="btn btn-primary" type="submit">Tetapkan kelas</button>
        ${selected.classId ? '<button class="btn btn-outline workspace-destructive" type="submit" value="remove" formnovalidate>Keluarkan dari kelas</button>' : ""}</div>
      </form>`);
    }
  });

  content.addEventListener("input", (event) => {
    const { id, value } = event.target;
    if (id === "filter-student-search") {
      page = 1;
      search = value;
      renderStudentRows();
    } else if (id === "filter-teacher-search") {
      teacherSearch = value;
      renderTeacherRows();
    } else if (id === "filter-account-search") {
      page = 1;
      accountSearch = value;
      renderAccountRows();
    }
  });

  content.addEventListener("click", ({ target }) => {
    const button = target.closest("#directory-pagination button[data-page]");
    if (!button) return;
    const direction = Math.sign(Number(button.dataset.page) - page);
    page = Number(button.dataset.page);
    if (studentsView) renderStudentRows();
    else renderAccountRows();
    const controls = document.getElementById("directory-pagination");
    (controls.querySelector(`button[data-page="${page + direction}"]:enabled`) || controls.querySelector("button:enabled"))?.focus();
  });

  content.addEventListener("change", (event) => {
    const input = event.target;
    if (input.id === "filter-school" || input.id === "filter-class") {
      page = 1;
      if (input.id === "filter-school") {
        school = input.value;
        grade = "";
      } else {
        grade = input.value;
      }
      for (const [key, value] of [["sekolah", school], ["kelas", grade]]) {
        if (value) filters.set(key, value);
        else filters.delete(key);
      }
      const query = filters.toString();
      window.history.replaceState(window.history.state, "", window.location.pathname + (query ? "?" + query : ""));
      render();
      document.getElementById(input.id).focus();
    } else if (input.id === "filter-account-role" || input.id === "filter-account-status") {
      page = 1;
      if (input.id === "filter-account-role") accountRole = input.value;
      else accountState = input.value;
      render();
      document.getElementById(input.id).focus();
    } else if (input.name === "role") {
      accountFields(input.form);
    } else if (input.name === "kind") {
      addSchoolOrClassFields(input.form);
    }
  });

  content.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const { operation, id } = event.target.dataset;
    const form = Object.fromEntries(new FormData(event.target));
    const remove = event.submitter?.value === "remove";
    const dialog = event.target.closest("dialog");
    const nextClass = remove ? null : form.classId || null;
    if (operation === "class" || operation === "student") {
      const student = data.students.find((entry) => entry.id === id);
      if (student?.classId && student.classId !== nextClass) {
        const target = data.classes.find((entry) => entry.id === nextClass);
        const accepted = await confirmDialog(content, {
          title: target ? "Pindahkan siswa" : "Keluarkan dari kelas",
          message: target ? `Pindahkan ${student.fullName} ke kelas ${target.name}?`
            : `Keluarkan ${student.fullName} dari kelas ${student.kelas}?`,
          confirmLabel: target ? "Pindahkan" : "Keluarkan",
          destructive: !target,
        });
        if (!accepted || !dialog?.open) return;
      }
    }
    const writes = {
      "school-or-class": () => form.kind === "class"
        ? api(`schools/${form.schoolId}/classes`, "POST", { name: form.className })
        : api("central/schools", "POST", { name: form.schoolName }),
      "school-edit": () => api(`central/schools/${id}`, "PATCH", { name: form.name, newClassName: form.newClassName }),
      account: () => api(id ? `central/accounts/${id}` : "central/accounts", id ? "PATCH" : "POST", {
        ...form, enabled: Boolean(form.enabled), approveRejected: form.approveRejected === "on",
      }),
      "delete-account": () => {
        if (!form.deleteMode) return;
        const deleteLearningData = form.deleteMode === "with-learning";
        const query = deleteLearningData ? "?deleteLearningData=1" : "";
        return api(`central/accounts/${encodeURIComponent(id)}${query}`, "DELETE");
      },
      class: () => api(`central/students/${id}/class`, "PATCH", { classId: nextClass }),
      student: () => bkApi(`bk/students/${encodeURIComponent(id)}`, "PATCH", {
        nis: form.nis?.trim() || null, classId: nextClass,
      }),
    };
    await save(writes[operation], dialog, event.submitter);
  });

  content.innerHTML = emptyState("Memuat data…", { icon: "spinner", role: "status" });
  await refresh();
}
