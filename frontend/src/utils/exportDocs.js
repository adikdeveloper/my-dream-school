// Dars rejalarini Word (.doc), Excel (.xls) va PDF (brauzer print oynasi)
// ko'rinishida yuklab olish. Yangi npm paketlar ishlatilmaydi.

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const multilineHtml = (value) => escapeHtml(value).replace(/\r?\n/g, '<br />');

const WEEKDAY_LABELS = {
  Sunday: 'Yakshanba',
  Monday: 'Dushanba',
  Tuesday: 'Seshanba',
  Wednesday: 'Chorshanba',
  Thursday: 'Payshanba',
  Friday: 'Juma',
  Saturday: 'Shanba'
};

const formatDate = (dateKey) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return dateKey || '';
  return `${match[3]}.${match[2]}.${match[1]}`;
};

const normalizeRows = (items = []) => (
  (Array.isArray(items) ? items : [])
    .filter((item) => item && !item.isAbsent)
    .map((item, index) => ({
      number: index + 1,
      date: formatDate(item.date),
      weekday: WEEKDAY_LABELS[item.weekday] || '',
      className: item.className || '',
      subjectName: item.subjectName || '',
      time: item.startTime
        ? `${item.startTime}${item.endTime ? `-${item.endTime}` : ''}`
        : '',
      topic: item.topic || '',
      plan: item.plan || '',
      homework: item.homework || ''
    }))
);

const safeFilePart = (value) => String(value || '')
  .trim()
  .replace(/\s+/g, '-')
  .replace(/[^\w\u0400-\u04FF-]+/g, '')
  .toLowerCase() || 'dars-rejalari';

const downloadBlob = (content, filename, mimeType) => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
};

const buildTable = (rows, { compact = false } = {}) => {
  const head = compact
    ? ['№', 'Sana', 'Sinf', 'Fan', 'Mavzu', 'Dars rejasi', 'Uyga vazifa']
    : ['№', 'Sana', 'Kun', 'Sinf', 'Fan', 'Vaqt', 'Mavzu', 'Dars rejasi', 'Uyga vazifa'];

  const body = rows.map((row) => {
    if (compact) {
      return `<tr>
        <td>${row.number}</td>
        <td>${escapeHtml(row.date)}</td>
        <td>${escapeHtml(row.className)}</td>
        <td>${escapeHtml(row.subjectName)}</td>
        <td>${escapeHtml(row.topic)}</td>
        <td class="wrap">${multilineHtml(row.plan)}</td>
        <td>${multilineHtml(row.homework)}</td>
      </tr>`;
    }
    return `<tr>
      <td>${row.number}</td>
      <td>${escapeHtml(row.date)}</td>
      <td>${escapeHtml(row.weekday)}</td>
      <td>${escapeHtml(row.className)}</td>
      <td>${escapeHtml(row.subjectName)}</td>
      <td>${escapeHtml(row.time)}</td>
      <td>${escapeHtml(row.topic)}</td>
      <td class="wrap">${multilineHtml(row.plan)}</td>
      <td>${multilineHtml(row.homework)}</td>
    </tr>`;
  }).join('');

  return `<table>
    <thead><tr>${head.map((label) => `<th>${label}</th>`).join('')}</tr></thead>
    <tbody>${body || `<tr><td colspan="${head.length}">Darslar topilmadi</td></tr>`}</tbody>
  </table>`;
};

/**
 * Word (.doc) faylini yuklab olish.
 */
export const exportLessonPlansWord = ({ items, monthLabel = '', className = '' } = {}) => {
  const rows = normalizeRows(items);
  if (rows.length === 0) return false;

  const subtitle = [monthLabel, className].filter(Boolean).join(' • ');
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>Dars rejalari</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: 'Times New Roman', Times, serif; font-size: 11pt; color: #111; }
  h1 { margin: 0 0 2px; font-size: 18pt; }
  .sub { margin: 0 0 12px; color: #555; font-size: 10pt; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #888; padding: 5px 6px; vertical-align: top; font-size: 9.5pt; }
  th { background: #f1e7cf; font-weight: bold; text-align: left; }
  td.wrap { width: 34%; }
</style>
</head>
<body>
  <h1>Dars rejalari</h1>
  <p class="sub">${escapeHtml(subtitle)}</p>
  ${buildTable(rows)}
</body>
</html>`;

  downloadBlob(
    `\uFEFF${html}`,
    `${safeFilePart(`dars-rejalari-${monthLabel}`)}.doc`,
    'application/msword;charset=utf-8'
  );
  return true;
};

/**
 * Excel (.xls) faylini yuklab olish (HTML-jadval asosida).
 */
export const exportLessonPlansExcel = ({ items, monthLabel = '', className = '' } = {}) => {
  const rows = normalizeRows(items);
  if (rows.length === 0) return false;

  const subtitle = [monthLabel, className].filter(Boolean).join(' • ');
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet>
<x:Name>Dars rejalari</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
</x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
<style>
  table { border-collapse: collapse; }
  th, td { border: 1px solid #b7b7b7; padding: 6px 8px; vertical-align: top; mso-number-format: "\\@"; }
  th { background: #f1e7cf; font-weight: bold; }
  .title { font-size: 14pt; font-weight: bold; }
  .sub { color: #555; }
</style>
</head>
<body>
  <table>
    <tr><td colspan="9" class="title">Dars rejalari</td></tr>
    <tr><td colspan="9" class="sub">${escapeHtml(subtitle)}</td></tr>
    <tr><td colspan="9"></td></tr>
  </table>
  ${buildTable(rows, { compact: true })}
</body>
</html>`;

  downloadBlob(
    `\uFEFF${html}`,
    `${safeFilePart(`dars-rejalari-${monthLabel}`)}.xls`,
    'application/vnd.ms-excel;charset=utf-8'
  );
  return true;
};

/**
 * PDF ko'rinishida chop etish (brauzerning print oynasi orqali).
 */
export const exportLessonPlansPdf = ({ items, monthLabel = '', className = '' } = {}) => {
  const rows = normalizeRows(items);
  if (rows.length === 0) return false;

  const win = window.open('', '_blank', 'width=1024,height=768');
  if (!win) return false;

  const subtitle = [monthLabel, className].filter(Boolean).join(' • ');
  const html = `<!DOCTYPE html>
<html lang="uz">
<head>
<meta charset="utf-8" />
<title>Dars rejalari — ${escapeHtml(monthLabel)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 14px 16px; font-family: 'Segoe UI', Arial, sans-serif; color: #111; }
  h1 { margin: 0 0 2px; font-size: 18px; }
  .sub { margin: 0 0 12px; color: #555; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #9aa4b2; padding: 5px 6px; vertical-align: top; font-size: 9.5px; line-height: 1.4; }
  th { background: #f3ead6; font-weight: 700; text-align: left; }
  td.wrap { width: 32%; white-space: pre-wrap; }
  tr { page-break-inside: avoid; }
  .toolbar { display: flex; justify-content: flex-end; margin-bottom: 10px; }
  .toolbar button { padding: 7px 14px; border: 0; border-radius: 7px; background: #1e3a8a; color: #fff; font-weight: 700; cursor: pointer; }
  @media print { .toolbar { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="toolbar"><button onclick="window.print()">PDF sifatida saqlash / Chop etish</button></div>
  <h1>Dars rejalari</h1>
  <p class="sub">${escapeHtml(subtitle)}</p>
  ${buildTable(rows)}
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    try {
      win.print();
    } catch (error) {
      // Foydalanuvchi print oynasini yopgan bo'lishi mumkin
    }
  }, 350);
  return true;
};
