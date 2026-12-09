// Excel (.xlsx) downloads. The writer is loaded only when someone clicks
// Download, so it does not add weight to every page.

const bold = (value) => ({ value, fontWeight: 'bold' });

/**
 * sheets: [{ name, header: ['Col', ...], rows: [[...], ...], widths?: [n, ...], title?: string }]
 * Downloads `fileName` (".xlsx" is added if missing).
 */
export async function downloadWorkbook(fileName, sheets) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const out = sheets.map((s) => {
    const data = [];
    if (s.title) data.push([bold(s.title)], []);
    data.push(s.header.map(bold));
    for (const row of s.rows) data.push(row.map((v) => (v === undefined ? null : v)));
    return {
      sheet: s.name.slice(0, 31),
      data,
      columns: (s.widths || s.header.map(() => 18)).map((width) => ({ width })),
      stickyRowsCount: s.title ? 3 : 1,
    };
  });
  const name = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  const blob = await writeExcelFile(out).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFileName(name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeFileName = (s) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
