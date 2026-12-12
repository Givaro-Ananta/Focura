const PAGE_SIZE = 50;

export function paginate(items, requestedPage) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, requestedPage), pages);
  const start = (page - 1) * PAGE_SIZE;
  return { rows: items.slice(start, start + PAGE_SIZE), start, page, pages };
}

export function paginationControls({ page, pages }, label) {
  if (pages < 2) return "";
  return `<nav class="workspace-actions" aria-label="Halaman ${label}">
    <button type="button" class="btn btn-outline" data-page="${page - 1}"${page === 1 ? " disabled" : ""}>Sebelumnya</button>
    <span class="workspace-meta" aria-live="polite">Halaman ${page} dari ${pages}</span>
    <button type="button" class="btn btn-outline" data-page="${page + 1}"${page === pages ? " disabled" : ""}>Berikutnya</button>
  </nav>`;
}
