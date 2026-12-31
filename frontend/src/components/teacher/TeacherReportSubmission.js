import React, { useCallback, useEffect, useMemo, useState } from 'react';
import apiService from '../../services/apiService';
import { schoolDateKey } from '../../utils/schoolTime';
import TeacherUiIcon from './TeacherUiIcon';
import './TeacherReportSubmission.css';

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktabr', 'Noyabr', 'Dekabr'
];

const WEEKDAYS_UZ = [
  'Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba',
  'Payshanba', 'Juma', 'Shanba'
];

// Har bir o'quvchi uchun alohida to'ldiriladigan 3 ta yo'nalish
const PROGRESS_FIELDS = [
  {
    key: 'learned',
    num: 1,
    title: "O'zlashtirgani",
    tone: 'green',
    description: "O'zlashtirgan mavzular va yutuqlar",
    placeholder: "Masalan: o'tilgan mavzularni o'zlashtirdi, misollarni mustaqil yechadi...",
    maxLength: 1000
  },
  {
    key: 'struggling',
    num: 2,
    title: 'Qiynalayotgani',
    tone: 'amber',
    description: "Qiyinchilik tug'dirayotgan joylar",
    placeholder: "Masalan: yangi mavzuda hisoblashlarda qiynalaydi, qo'shimcha mustahkamlash kerak...",
    maxLength: 1000
  },
  {
    key: 'correcting',
    num: 3,
    title: 'Tuzatilayotgani',
    tone: 'blue',
    description: "Ustida ishlanayotgan kamchiliklar",
    placeholder: "Masalan: qo'shimcha topshiriqlar va mashqlar orqali kamchiliklar ustida ishlanmoqda...",
    maxLength: 1000
  }
];

const EMPTY_PROGRESS = { learned: '', struggling: '', correcting: '' };

const normalizeStudentProgress = (summary) => ({
  learned: summary?.learned || '',
  struggling: summary?.struggling || '',
  correcting: summary?.correcting || ''
});

const pad2 = (value) => String(value).padStart(2, '0');

const parseDateKey = (dateKey) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
};

const formatLessonDate = (dateKey) => {
  const date = parseDateKey(dateKey);
  if (!date) return dateKey || '—';
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()} · ${WEEKDAYS_UZ[date.getDay()]}`;
};

const formatShortDate = (dateKey) => {
  const date = parseDateKey(dateKey);
  if (!date) return dateKey || '—';
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}`;
};

// Maktab vaqti (UTC+5) bo'yicha sana-vaqt
const formatSchoolDateTime = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const school = new Date(date.getTime() + 5 * 3600000);
  return `${pad2(school.getUTCDate())}.${pad2(school.getUTCMonth() + 1)}.${school.getUTCFullYear()} ${pad2(school.getUTCHours())}:${pad2(school.getUTCMinutes())}`;
};

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const parseGradeNumber = (value) => {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(',', '.').trim();
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0 || number > 5) return null;
  return number;
};

const computeStudentAverage = (student, lessons) => {
  const numbers = [];
  for (const lesson of lessons) {
    const number = parseGradeNumber(student.results?.[lesson.key]);
    if (number !== null) numbers.push(number);
  }
  if (numbers.length === 0) return null;
  return numbers.reduce((sum, number) => sum + number, 0) / numbers.length;
};

const formatAverage = (average) => {
  if (average === null || average === undefined) return '—';
  return String(Math.round(average * 100) / 100);
};

const studentFullName = (student) => (
  `${student.firstName || ''} ${student.lastName || ''}`.trim() || '—'
);

const schoolNowParts = (() => {
  const parts = schoolDateKey(new Date()).split('-').map(Number);
  return { year: parts[0], month: parts[1] };
})();

const TeacherReportSubmission = () => {
  const [classes, setClasses] = useState([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [classesReloadKey, setClassesReloadKey] = useState(0);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [year, setYear] = useState(schoolNowParts.year);
  const [month, setMonth] = useState(schoolNowParts.month);

  const [report, setReport] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [students, setStudents] = useState([]);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  const yearOptions = useMemo(() => {
    const current = schoolNowParts.year;
    return [current, current - 1, current - 2, current - 3];
  }, []);

  // O'qituvchi dars o'tadigan sinflar
  useEffect(() => {
    let cancelled = false;
    setClassesLoading(true);
    apiService.getTeacherReportClasses()
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data) ? data : [];
        setClasses(list);
        setError('');
        if (list.length > 0) {
          setSelectedClassId((prev) => prev || String(list[0]._id));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.response?.data?.message || "Sinflar ro'yxatini yuklashda xatolik yuz berdi");
      })
      .finally(() => {
        if (!cancelled) setClassesLoading(false);
      });
    return () => { cancelled = true; };
  }, [classesReloadKey]);

  // Tanlangan sinf + oy uchun hisobot
  useEffect(() => {
    if (!selectedClassId) {
      setReport(null);
      setLessons([]);
      setStudents([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setNotice(null);

    apiService.getTeacherMonthlyReport({ classId: selectedClassId, year, month })
      .then((data) => {
        if (cancelled) return;
        setReport(data);
        setLessons(Array.isArray(data?.lessons) ? data.lessons : []);
        setStudents((Array.isArray(data?.students) ? data.students : []).map((student) => ({
          ...student,
          results: student.results && typeof student.results === 'object' ? { ...student.results } : {},
          summary: normalizeStudentProgress(student.summary)
        })));
        setSavedAt(data?.updatedAt || null);
        setDirty(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setReport(null);
        setLessons([]);
        setStudents([]);
        setError(err?.response?.data?.message || "Hisobot ma'lumotlarini yuklashda xatolik yuz berdi");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [selectedClassId, year, month, reloadKey]);

  const canDiscard = useCallback(() => {
    if (!dirty) return true;
    return window.confirm("Saqlanmagan o'zgarishlar bor. Davom etilsinmi?");
  }, [dirty]);

  const handleClassChange = (event) => {
    const next = event.target.value;
    if (next === selectedClassId) return;
    if (!canDiscard()) return;
    setSelectedClassId(next);
  };

  const handleMonthChange = (event) => {
    const next = Number(event.target.value);
    if (next === month) return;
    if (!canDiscard()) return;
    setMonth(next);
  };

  const handleYearChange = (event) => {
    const next = Number(event.target.value);
    if (next === year) return;
    if (!canDiscard()) return;
    setYear(next);
  };

  const markDirty = () => {
    setDirty(true);
    setNotice(null);
  };

  const updateLessonTopic = (key, value) => {
    setLessons((prev) => prev.map((lesson) => (
      lesson.key === key ? { ...lesson, topic: value } : lesson
    )));
    markDirty();
  };

  const updateResult = (studentId, lessonKey, value) => {
    setStudents((prev) => prev.map((student) => (
      String(student.student) === String(studentId)
        ? { ...student, results: { ...student.results, [lessonKey]: value } }
        : student
    )));
    markDirty();
  };

  const updateMonthlyResult = (studentId, value) => {
    setStudents((prev) => prev.map((student) => (
      String(student.student) === String(studentId)
        ? { ...student, monthlyResult: value }
        : student
    )));
    markDirty();
  };

  const updateStudentProgress = (studentId, field, value) => {
    setStudents((prev) => prev.map((student) => (
      String(student.student) === String(studentId)
        ? { ...student, summary: { ...EMPTY_PROGRESS, ...student.summary, [field]: value } }
        : student
    )));
    markDirty();
  };

  const selectedClass = classes.find((cls) => String(cls._id) === String(selectedClassId));
  const className = report?.class?.name || selectedClass?.name || 'Sinf';
  const teacherName = report?.teacherName || '';

  const classAverage = useMemo(() => {
    const averages = students
      .map((student) => computeStudentAverage(student, lessons))
      .filter((value) => value !== null);
    if (averages.length === 0) return null;
    return averages.reduce((sum, value) => sum + value, 0) / averages.length;
  }, [students, lessons]);

  const buildPayload = () => ({
    classId: selectedClassId,
    year,
    month,
    lessons: lessons.map((lesson) => ({
      key: lesson.key,
      date: lesson.date,
      weekday: lesson.weekday || '',
      periodIndex: lesson.periodIndex ?? 0,
      startTime: lesson.startTime || '',
      endTime: lesson.endTime || '',
      subjectId: lesson.subjectId || null,
      subjectName: lesson.subjectName || '',
      topic: lesson.topic || '',
      isSubstitution: Boolean(lesson.isSubstitution)
    })),
    students: students.map((student) => ({
      student: student.student,
      firstName: student.firstName || '',
      lastName: student.lastName || '',
      studentId: student.studentId || '',
      results: student.results || {},
      monthlyResult: student.monthlyResult || '',
      summary: normalizeStudentProgress(student.summary)
    })),
    status: 'submitted'
  });

  const handleSave = async () => {
    if (!selectedClassId || saving) return false;
    setSaving(true);
    setError('');
    try {
      const saved = await apiService.saveTeacherMonthlyReport(buildPayload());
      setDirty(false);
      setSavedAt(saved?.updatedAt || new Date().toISOString());
      setNotice({ type: 'success', text: "Hisobot saqlandi. Endi PDF yuklab olishingiz mumkin." });
      return true;
    } catch (err) {
      setNotice({ type: 'error', text: err?.response?.data?.message || "Hisobotni saqlashda xatolik yuz berdi" });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const buildPrintHtml = (savedAtOverride) => {
    const monthLabel = `${MONTHS_UZ[month - 1] || ''} ${year}`;
    const reportDateLabel = savedAtOverride || savedAt ? formatSchoolDateTime(savedAtOverride || savedAt) : '';

    const lessonsHtml = lessons.length === 0
      ? '<tr><td colspan="5" class="empty">Bu oyda o\'tilgan darslar topilmadi.</td></tr>'
      : lessons.map((lesson, index) => `
        <tr>
          <td class="center">${index + 1}</td>
          <td class="nowrap">${escapeHtml(formatLessonDate(lesson.date))}</td>
          <td class="nowrap">${escapeHtml(lesson.startTime ? `${lesson.startTime}${lesson.endTime ? `–${lesson.endTime}` : ''}` : '—')}</td>
          <td>${escapeHtml(lesson.subjectName || '—')}${lesson.isSubstitution ? " (o'rinbosar)" : ''}</td>
          <td>${escapeHtml(lesson.topic || '—')}</td>
        </tr>`).join('');

    const resultHeaders = lessons.map((lesson) => (
      `<th><span class="th-date">${escapeHtml(formatShortDate(lesson.date))}</span><span class="th-sub">${escapeHtml(lesson.subjectName || '—')}</span></th>`
    )).join('');

    const resultsHtml = students.length === 0
      ? `<tr><td colspan="${4 + lessons.length}" class="empty">Sinfda o'quvchilar topilmadi.</td></tr>`
      : students.map((student, index) => {
        const average = computeStudentAverage(student, lessons);
        const cells = lessons.map((lesson) => (
          `<td class="center">${escapeHtml(student.results?.[lesson.key] || '—')}</td>`
        )).join('');
        return `
          <tr>
            <td class="center">${index + 1}</td>
            <td>${escapeHtml(studentFullName(student))}${student.studentId ? `<div class="sid">${escapeHtml(student.studentId)}</div>` : ''}</td>
            ${cells}
            <td class="center strong">${escapeHtml(formatAverage(average))}</td>
            <td>${escapeHtml(student.monthlyResult || '—')}</td>
          </tr>`;
      }).join('');

    const progressHtml = students.length === 0
      ? '<tr><td colspan="5" class="empty">Sinfda o\'quvchilar topilmadi.</td></tr>'
      : students.map((student, index) => {
        const progress = normalizeStudentProgress(student.summary);
        return `
          <tr>
            <td class="center">${index + 1}</td>
            <td>${escapeHtml(studentFullName(student))}${student.studentId ? `<div class="sid">${escapeHtml(student.studentId)}</div>` : ''}</td>
            <td class="progress-cell">${escapeHtml(progress.learned || '—')}</td>
            <td class="progress-cell">${escapeHtml(progress.struggling || '—')}</td>
            <td class="progress-cell">${escapeHtml(progress.correcting || '—')}</td>
          </tr>`;
      }).join('');

    return `<!DOCTYPE html>
<html lang="uz">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(`Hisobot_${className}_${monthLabel}`)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #101828; font-family: Arial, Helvetica, sans-serif; font-size: 11px; }
    h1 { margin: 0 0 4px; color: #0b1f3a; font-size: 19px; }
    .meta { display: flex; flex-wrap: wrap; gap: 6px 20px; margin-bottom: 12px; color: #475467; font-size: 11px; }
    .meta b { color: #101828; }
    h2 { margin: 14px 0 6px; padding-bottom: 4px; border-bottom: 2px solid #0b1f3a; color: #0b1f3a; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
    th, td { padding: 4px 6px; border: 1px solid #cbd5e1; text-align: left; vertical-align: top; word-break: break-word; }
    th { background: #f1f5f9; color: #334155; font-size: 9px; font-weight: 700; }
    td { font-size: 9.5px; }
    tr { page-break-inside: avoid; }
    .center { text-align: center; }
    .nowrap { white-space: nowrap; }
    .strong { font-weight: 700; }
    .empty { color: #98a2b3; font-style: italic; text-align: center; }
    .sid { margin-top: 1px; color: #98a2b3; font-size: 8px; }
    .th-date { display: block; font-size: 9px; font-weight: 700; }
    .th-sub { display: block; color: #64748b; font-size: 7.5px; font-weight: 500; }
    .th-green { background: #e9f7f0; color: #167a51; }
    .th-amber { background: #fdf3df; color: #8a5a0f; }
    .th-blue { background: #eaf1fd; color: #2257b5; }
    .progress-cell { white-space: pre-wrap; font-size: 9.5px; line-height: 1.45; }
    .foot { margin-top: 12px; color: #98a2b3; font-size: 8.5px; text-align: right; }
    @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style>
</head>
<body>
  <h1>Oylik o'qituvchi hisoboti</h1>
  <div class="meta">
    <span><b>Sinf:</b> ${escapeHtml(className)}</span>
    <span><b>Oy:</b> ${escapeHtml(monthLabel)}</span>
    <span><b>O'qituvchi:</b> ${escapeHtml(teacherName || '—')}</span>
    <span><b>O'quvchilar:</b> ${students.length} ta</span>
    <span><b>Darslar:</b> ${lessons.length} ta</span>
  </div>

  <h2>1. Darslar va mavzular</h2>
  <table>
    <thead>
      <tr>
        <th style="width:28px" class="center">№</th>
        <th style="width:150px">Sana</th>
        <th style="width:80px">Vaqt</th>
        <th style="width:130px">Fan</th>
        <th>Mavzu</th>
      </tr>
    </thead>
    <tbody>${lessonsHtml}</tbody>
  </table>

  <h2>2. O'quvchilar ro'yxati va oylik natijalar</h2>
  <table>
    <thead>
      <tr>
        <th style="width:26px" class="center">№</th>
        <th style="width:150px">O'quvchi</th>
        ${resultHeaders}
        <th style="width:48px" class="center">O'rtacha</th>
        <th style="width:110px">Oylik natija</th>
      </tr>
    </thead>
    <tbody>${resultsHtml}</tbody>
  </table>

  <h2>3. Har bir o'quvchi bo'yicha tahlil</h2>
  <table>
    <thead>
      <tr>
        <th style="width:26px" class="center">№</th>
        <th style="width:150px">O'quvchi</th>
        <th class="th-green">1. O'zlashtirgani</th>
        <th class="th-amber">2. Qiynalayotgani</th>
        <th class="th-blue">3. Tuzatilayotgani</th>
      </tr>
    </thead>
    <tbody>${progressHtml}</tbody>
  </table>

  <div class="foot">
    ${reportDateLabel ? `Saqlangan vaqt: ${escapeHtml(reportDateLabel)} · ` : ''}Hisobot ${escapeHtml(formatSchoolDateTime(new Date()))} da PDF uchun tayyorlandi.
  </div>
</body>
</html>`;
  };

  const handleDownloadPdf = async () => {
    if (!selectedClassId || loading) return;
    const pdfWindow = window.open('', '_blank', 'width=1100,height=800');
    if (!pdfWindow) {
      setNotice({ type: 'error', text: "Brauzer yangi oynani blokladi. PDF yuklab olish uchun popup ruxsatini yoqing." });
      return;
    }
    try {
      pdfWindow.document.write('<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><title>Hisobot tayyorlanmoqda...</title></head><body style="font-family:Arial,sans-serif;padding:24px;color:#101828;">Hisobot tayyorlanmoqda...</body></html>');
      pdfWindow.document.close();
    } catch (e) {
      // placeholder yozish muvaffaqiyatsiz bo'lsa ham davom etamiz
    }

    const wasDirty = dirty;
    if (wasDirty) {
      const saved = await handleSave();
      if (!saved) {
        try { pdfWindow.close(); } catch (e) { /* ignore */ }
        return;
      }
    }

    const html = buildPrintHtml(wasDirty ? new Date().toISOString() : null);
    pdfWindow.document.open();
    pdfWindow.document.write(html);
    pdfWindow.document.close();
    pdfWindow.focus();
    setTimeout(() => {
      try { pdfWindow.print(); } catch (e) { /* ignore */ }
    }, 400);
  };

  if (classesLoading) {
    return (
      <div className="rs-wrap">
        <div className="rs-loading">
          <div className="spinner-small"></div>
          <span>Sinflar yuklanmoqda...</span>
        </div>
      </div>
    );
  }

  if (classes.length === 0) {
    return (
      <div className="rs-wrap">
        {error && (
          <div className="error-banner">
            <span className="error-icon-small"><TeacherUiIcon name="warning" size={17} /></span>
            <span>{error}</span>
            <button type="button" className="retry-btn-small" onClick={() => setClassesReloadKey((key) => key + 1)}>
              Qayta urinish
            </button>
          </div>
        )}
        <div className="empty-message">
          <div className="empty-icon-small"><TeacherUiIcon name="report" size={24} /></div>
          <p>Sizga hali dars o'tadigan sinflar biriktirilmagan</p>
          <small>Jadval yoki fan biriktirilgach, bu yerda sinflar va o'quvchilar ro'yxati chiqadi.</small>
        </div>
      </div>
    );
  }

  return (
    <div className="rs-wrap">
      <div className="rs-head">
        <div>
          <h2 className="section-title">
            <TeacherUiIcon name="edit" size={18} /> Oylik hisobot topshirish
          </h2>
          <p className="rs-head-sub">
            Sinf va oyni tanlang — darslar, o'quvchilar ro'yxati va natijalar jadvali chiqadi.
          </p>
        </div>
        {dirty ? (
          <span className="rs-badge rs-badge-dirty">Saqlanmagan o'zgarishlar</span>
        ) : savedAt ? (
          <span className="rs-badge rs-badge-saved">
            <TeacherUiIcon name="check" size={12} /> Saqlangan · {formatSchoolDateTime(savedAt)}
          </span>
        ) : null}
      </div>

      <div className="rs-guide">
        <strong>Qanday to'ldiriladi?</strong>
        <ol>
          <li>Sinf va oyni tanlang — siz dars o'tadigan sinflar va o'quvchilar ro'yxati chiqadi.</li>
          <li><b>1-bo'lim:</b> dars o'tilgan sanalar va har bir sana uchun mavzuni yozing.</li>
          <li><b>2-bo'lim:</b> har bir o'quvchi uchun dars natijalari, oylik natija hamda «O'zlashtirgani», «Qiynalayotgani», «Tuzatilayotgani» maydonlarini to'ldiring.</li>
          <li><b>Saqlash</b> tugmasini bosing va <b>PDF yuklab olish</b> orqali hisobotni yuklab oling.</li>
        </ol>
      </div>

      <div className="rs-toolbar">
        <div className="rs-field">
          <label htmlFor="rs-class">Sinf</label>
          <select
            id="rs-class"
            className="filter-select"
            value={selectedClassId}
            onChange={handleClassChange}
            disabled={saving}
          >
            {classes.map((cls) => (
              <option key={cls._id} value={cls._id}>{cls.name}</option>
            ))}
          </select>
        </div>
        <div className="rs-field">
          <label htmlFor="rs-month">Oy</label>
          <select
            id="rs-month"
            className="filter-select"
            value={month}
            onChange={handleMonthChange}
            disabled={saving}
          >
            {MONTHS_UZ.map((name, index) => (
              <option key={name} value={index + 1}>{name}</option>
            ))}
          </select>
        </div>
        <div className="rs-field">
          <label htmlFor="rs-year">Yil</label>
          <select
            id="rs-year"
            className="filter-select"
            value={year}
            onChange={handleYearChange}
            disabled={saving}
          >
            {yearOptions.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>
        <div className="rs-toolbar-actions">
          <button
            type="button"
            className="rs-btn rs-btn-ghost"
            onClick={handleSave}
            disabled={saving || loading || !selectedClassId}
          >
            <TeacherUiIcon name="save" size={14} /> {saving ? 'Saqlanmoqda...' : 'Saqlash'}
          </button>
          <button
            type="button"
            className="rs-btn rs-btn-gold"
            onClick={handleDownloadPdf}
            disabled={saving || loading || !selectedClassId}
          >
            <TeacherUiIcon name="download" size={14} /> PDF yuklab olish
          </button>
        </div>
      </div>

      {error && (
        <div className="error-banner">
          <span className="error-icon-small"><TeacherUiIcon name="warning" size={17} /></span>
          <span>{error}</span>
          <button
            type="button"
            className="retry-btn-small"
            onClick={() => {
              setError('');
              setReloadKey((key) => key + 1);
            }}
          >
            Qayta urinish
          </button>
        </div>
      )}

      {notice && (
        <div className={`rs-notice rs-notice-${notice.type}`}>
          <span>{notice.text}</span>
          <button
            type="button"
            className="rs-notice-close"
            onClick={() => setNotice(null)}
            aria-label="Yopish"
          >
            <TeacherUiIcon name="close" size={13} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="rs-loading">
          <div className="spinner-small"></div>
          <span>Hisobot ma'lumotlari yuklanmoqda...</span>
        </div>
      ) : report ? (
        <>
          {/* 1. Darslar va mavzular */}
          <div className="rs-card">
            <div className="rs-card-head">
              <div>
                <h3 className="rs-card-title">
                  <span className="rs-step-num">1</span>
                  <TeacherUiIcon name="calendar" size={16} /> Darslar va mavzular
                </h3>
                <p className="rs-card-sub">
                  {className} sinfi · {MONTHS_UZ[month - 1]} {year} · O'tilgan darslar: {lessons.length} ta
                </p>
              </div>
            </div>
            <p className="rs-hint">
              Bu ro'yxat jadval asosida avtomatik tuziladi. Har bir sana uchun dars mavzusini yozing yoki tahrirlang.
            </p>
            {lessons.length === 0 ? (
              <div className="rs-empty">
                Bu oyda o'tilgan darslar topilmadi. Sana kelajakda bo'lsa yoki jadval biriktirilmagan bo'lsa, darslar chiqmaydi.
              </div>
            ) : (
              <div className="rs-table-scroll">
                <table className="rs-table rs-lessons-table">
                  <thead>
                    <tr>
                      <th className="rs-col-num">№</th>
                      <th>Sana</th>
                      <th>Vaqt</th>
                      <th>Fan</th>
                      <th className="rs-col-topic">Mavzu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lessons.map((lesson, index) => (
                      <tr key={lesson.key}>
                        <td className="rs-col-num">{index + 1}</td>
                        <td className="rs-nowrap">{formatLessonDate(lesson.date)}</td>
                        <td className="rs-nowrap">
                          {lesson.startTime
                            ? `${lesson.startTime}${lesson.endTime ? `–${lesson.endTime}` : ''}`
                            : '—'}
                        </td>
                        <td>
                          {lesson.subjectName || '—'}
                          {lesson.isSubstitution && <span className="rs-sub-tag">o'rinbosar</span>}
                        </td>
                        <td>
                          <input
                            type="text"
                            className="rs-input rs-topic-input"
                            value={lesson.topic || ''}
                            onChange={(event) => updateLessonTopic(lesson.key, event.target.value)}
                            placeholder="Dars mavzusini yozing..."
                            maxLength={500}
                            aria-label={`${formatLessonDate(lesson.date)} dars mavzusi`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 2. O'quvchilar ro'yxati va natijalar */}
          <div className="rs-card">
            <div className="rs-card-head">
              <div>
                <h3 className="rs-card-title">
                  <span className="rs-step-num">2</span>
                  <TeacherUiIcon name="users" size={16} /> O'quvchilar ro'yxati, natijalar va tahlil
                </h3>
                <p className="rs-card-sub">
                  {className} sinfi · O'quvchilar: {students.length} ta
                  {classAverage !== null ? ` · Sinf o'rtachasi: ${formatAverage(classAverage)} / 5` : ''}
                </p>
              </div>
            </div>
            <p className="rs-hint">
              Har bir dars ustuniga o'quvchining natijasini yozing (1–5 baho yoki izoh). «O'rtacha» avtomatik hisoblanadi,
              «Oylik natija» ustuniga yakuniy baho yoki xulosa yoziladi. Oxirgi 3 ustun — har bir o'quvchi uchun alohida:
              «O'zlashtirgani», «Qiynalayotgani» va «Tuzatilayotgani».
            </p>
            {students.length === 0 ? (
              <div className="rs-empty">Sinfda o'quvchilar topilmadi.</div>
            ) : (
              <div className="rs-table-scroll rs-matrix-scroll">
                <table className="rs-table rs-matrix">
                  <thead>
                    <tr>
                      <th className="rs-sticky-col rs-col-num">№</th>
                      <th className="rs-sticky-col rs-sticky-name">O'quvchi</th>
                      {lessons.map((lesson) => (
                        <th
                          key={lesson.key}
                          className="rs-lesson-th"
                          title={`${formatLessonDate(lesson.date)} · ${lesson.subjectName || ''}${lesson.topic ? ` · ${lesson.topic}` : ''}`}
                        >
                          <span className="rs-th-date">{formatShortDate(lesson.date)}</span>
                          <span className="rs-th-sub">{lesson.subjectName || '—'}</span>
                        </th>
                      ))}
                      <th className="rs-col-avg">O'rtacha</th>
                      <th className="rs-col-monthly">Oylik natija</th>
                      {PROGRESS_FIELDS.map((field) => (
                        <th
                          key={field.key}
                          className={`rs-col-progress rs-col-progress-${field.tone}`}
                          title={field.description}
                        >
                          <span className="rs-progress-dot" aria-hidden="true" />
                          {field.title}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((student, index) => {
                      const average = computeStudentAverage(student, lessons);
                      return (
                        <tr key={student.student}>
                          <td className="rs-sticky-col rs-col-num">{index + 1}</td>
                          <td className="rs-sticky-col rs-sticky-name">
                            <div className="rs-student-name">{studentFullName(student)}</div>
                            {student.studentId && <div className="rs-student-id">{student.studentId}</div>}
                          </td>
                          {lessons.map((lesson) => (
                            <td key={lesson.key} className="rs-result-cell">
                              <input
                                type="text"
                                className="rs-input rs-score-input"
                                value={student.results?.[lesson.key] ?? ''}
                                onChange={(event) => updateResult(student.student, lesson.key, event.target.value)}
                                placeholder="—"
                                maxLength={20}
                                aria-label={`${studentFullName(student)} — ${formatLessonDate(lesson.date)}`}
                              />
                            </td>
                          ))}
                          <td className="rs-col-avg">
                            <span className={`rs-avg-badge${average === null ? ' empty' : ''}`}>
                              {formatAverage(average)}
                            </span>
                          </td>
                          <td className="rs-col-monthly">
                            <input
                              type="text"
                              className="rs-input rs-monthly-input"
                              value={student.monthlyResult || ''}
                              onChange={(event) => updateMonthlyResult(student.student, event.target.value)}
                              placeholder="Yakuniy baho..."
                              maxLength={100}
                              aria-label={`${studentFullName(student)} oylik natijasi`}
                            />
                          </td>
                          {PROGRESS_FIELDS.map((field) => (
                            <td
                              key={field.key}
                              className={`rs-col-progress rs-col-progress-${field.tone}`}
                            >
                              <textarea
                                className="rs-progress-input"
                                value={student.summary?.[field.key] || ''}
                                onChange={(event) => updateStudentProgress(student.student, field.key, event.target.value)}
                                placeholder={field.placeholder}
                                rows={2}
                                maxLength={field.maxLength}
                                aria-label={`${studentFullName(student)} — ${field.title}`}
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="rs-save-row">
              <button
                type="button"
                className="rs-btn rs-btn-primary"
                onClick={handleSave}
                disabled={saving || loading || !selectedClassId}
              >
                <TeacherUiIcon name="save" size={14} /> {saving ? 'Saqlanmoqda...' : 'Hisobotni saqlash'}
              </button>
              <button
                type="button"
                className="rs-btn rs-btn-gold"
                onClick={handleDownloadPdf}
                disabled={saving || loading || !selectedClassId}
              >
                <TeacherUiIcon name="download" size={14} /> PDF yuklab olish
              </button>
              <span className="rs-save-note">
                Saqlash tugmasi mavzular, natijalar va har bir o'quvchi xulosalarini bazaga yozadi.
              </span>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};

export default TeacherReportSubmission;
