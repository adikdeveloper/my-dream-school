import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import apiService from '../../services/apiService';
import { schoolDateKey } from '../../utils/schoolTime';
import { formatUzShortDate } from '../../utils/uzDate';
import ProGate from './ProGate';
import TeacherUiIcon from './TeacherUiIcon';
import './TeacherAutomation.css';

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktabr', 'Noyabr', 'Dekabr'
];

const currentSchoolMonth = () => {
  const parts = schoolDateKey(new Date()).split('-').map(Number);
  return { year: parts[0], month: parts[1] };
};

const prevMonthOf = (year, month) => (
  month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 }
);

const REPORT_STATUS = {
  submitted: { label: 'Tasdiqlangan', icon: 'check' },
  draft: { label: 'Qoralama', icon: 'edit' },
  none: { label: 'Yaratilmagan', icon: 'clock' }
};

const REMINDER_ICON = {
  danger: 'warning',
  warning: 'clock',
  info: 'info'
};

const TeacherAutomation = () => {
  const { user } = useAuth();
  const isPro = user?.plan === 'pro';

  const nowMonth = useMemo(() => currentSchoolMonth(), []);
  const defaultPrev = useMemo(() => prevMonthOf(nowMonth.year, nowMonth.month), [nowMonth]);
  const [reportYear, setReportYear] = useState(defaultPrev.year);
  const [reportMonth, setReportMonth] = useState(defaultPrev.month);

  const [reminders, setReminders] = useState([]);
  const [reminderStats, setReminderStats] = useState({ total: 0, urgent: 0 });
  const [remindersLoading, setRemindersLoading] = useState(true);
  const [classes, setClasses] = useState([]);
  const [statusLoading, setStatusLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [generating, setGenerating] = useState('');
  const [lastResult, setLastResult] = useState(null);

  const loadReminders = useCallback(async () => {
    if (!isPro) {
      setRemindersLoading(false);
      return;
    }
    setRemindersLoading(true);
    try {
      const data = await apiService.getProReminders();
      setReminders(Array.isArray(data?.reminders) ? data.reminders : []);
      setReminderStats(data?.counts || { total: 0, urgent: 0 });
    } catch (err) {
      setError(err?.response?.data?.message || "Eslatmalarni yuklashda xatolik yuz berdi");
      setReminders([]);
      setReminderStats({ total: 0, urgent: 0 });
    } finally {
      setRemindersLoading(false);
    }
  }, [isPro]);

  const loadStatus = useCallback(async () => {
    if (!isPro) {
      setStatusLoading(false);
      return;
    }
    setStatusLoading(true);
    try {
      const data = await apiService.getAutoReportStatus({ year: reportYear, month: reportMonth });
      setClasses(Array.isArray(data?.classes) ? data.classes : []);
    } catch (err) {
      setError(err?.response?.data?.message || "Hisobotlar holatini yuklashda xatolik yuz berdi");
      setClasses([]);
    } finally {
      setStatusLoading(false);
    }
  }, [isPro, reportYear, reportMonth]);

  useEffect(() => {
    loadReminders();
  }, [loadReminders]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  const shiftReportMonth = (offset) => {
    if (generating) return;
    let month = reportMonth + offset;
    let year = reportYear;
    if (month < 1) { month = 12; year -= 1; }
    if (month > 12) { month = 1; year += 1; }
    setReportMonth(month);
    setReportYear(year);
    setLastResult(null);
    setNotice(null);
    setError('');
  };

  const refreshAll = () => {
    setError('');
    loadReminders();
    loadStatus();
  };

  const runAutoReport = async (classId = '') => {
    if (generating) return;
    setGenerating(classId || 'all');
    setError('');
    setNotice(null);
    try {
      const payload = { year: reportYear, month: reportMonth };
      if (classId) payload.classId = classId;
      const data = await apiService.generateAutoReport(payload);
      setLastResult(data || null);
      setNotice({
        type: data?.generated?.length > 0 ? 'success' : 'info',
        message: data?.message || "Avtomatik hisobot bajarildi"
      });
      await Promise.all([loadStatus(), loadReminders()]);
    } catch (err) {
      setError(err?.response?.data?.message || "Avtomatik hisobot yaratishda xatolik yuz berdi");
    } finally {
      setGenerating('');
    }
  };

  if (!isPro) {
    return (
      <div className="tau-page">
        <header className="tau-head">
          <div>
            <p className="tau-eyebrow"><TeacherUiIcon name="sparkle" size={12} /> Pro imkoniyat</p>
            <h1 className="tau-title">Avtomatlashtirish</h1>
            <p className="tau-subtitle">
              Aqlli eslatmalar, avtomatik oylik hisobotlar va takrorlanuvchi topshiriqlar bilan vaqtingizni tejang.
            </p>
          </div>
        </header>
        <ProGate
          title="Avtomatlashtirish — Pro tarifda"
          description="Pro tarifda tizim siz uchun muhim ishlarni eslatib turadi, oylik hisobotlarni avtomatik to'ldiradi va takrorlanuvchi topshiriqlarni rejalashtiradi."
          features={[
            'Aqlli eslatmalar: tekshirilmagan vazifalar, topshirilmagan hisobotlar, muddati yaqin ishlar',
            "Avtomatik oylik hisobot: darslar va o'quvchi natijalari asosida bir bosishda to'ldirish",
            'Takrorlanuvchi topshiriqlar: haftalik nusxalarni avtomatik yaratish',
            'Pro muddati tugashidan oldin ogohlantirish',
            'Barcha Pro imkoniyatlari: chuqur analitika, AI dars rejasi, 10 MB materiallar'
          ]}
        />
      </div>
    );
  }

  const monthLabel = `${MONTHS_UZ[reportMonth - 1] || ''} ${reportYear}`;
  const submittedCount = classes.filter((item) => item.status === 'submitted').length;
  const draftCount = classes.filter((item) => item.status === 'draft').length;
  const noneCount = classes.filter((item) => !item.status || item.status === 'none').length;

  return (
    <div className="tau-page">
      <header className="tau-head">
        <div>
          <p className="tau-eyebrow"><TeacherUiIcon name="sparkle" size={12} /> Pro imkoniyat</p>
          <h1 className="tau-title">Avtomatlashtirish</h1>
          <p className="tau-subtitle">
            Tizim muhim ishlarni o'zi eslatadi, oylik hisobotlarni avtomatik to'ldiradi va takrorlanuvchi vazifalarni boshqaradi.
          </p>
        </div>
        <button
          type="button"
          className="tau-refresh"
          onClick={refreshAll}
          disabled={remindersLoading || statusLoading || Boolean(generating)}
        >
          <TeacherUiIcon name="refresh" size={15} /> Yangilash
        </button>
      </header>

      {error && (
        <div className="tau-alert is-error">
          <TeacherUiIcon name="warning" size={16} /> {error}
        </div>
      )}
      {notice && (
        <div className={`tau-alert is-${notice.type === 'success' ? 'success' : 'info'}`}>
          <TeacherUiIcon name={notice.type === 'success' ? 'check' : 'info'} size={16} /> {notice.message}
        </div>
      )}

      <div className="tau-grid">
        <section className="tau-card tau-reminders-card">
          <div className="tau-card-head">
            <div>
              <h2><TeacherUiIcon name="bell" size={17} /> Aqlli eslatmalar</h2>
              <p>Muddatlar, tekshirilmagan vazifalar va hisobotlar bo'yicha avtomatik ogohlantirishlar</p>
            </div>
            <div className="tau-head-badges">
              {reminderStats.urgent > 0 && (
                <span className="tau-badge is-danger">{reminderStats.urgent} ta shoshilinch</span>
              )}
              <span className="tau-badge">{reminderStats.total} ta eslatma</span>
            </div>
          </div>

          {remindersLoading ? (
            <div className="tau-loading"><span className="tau-spinner" /> Eslatmalar tekshirilmoqda...</div>
          ) : reminders.length === 0 ? (
            <div className="tau-empty is-success">
              <span className="tau-empty-icon is-green"><TeacherUiIcon name="check" size={22} /></span>
              <div>
                <strong>Hammasi joyida!</strong>
                <span>Hozircha sizga tegishli shoshilinch eslatmalar yo'q.</span>
              </div>
            </div>
          ) : (
            <div className="tau-reminder-list">
              {reminders.map((reminder) => (
                <article key={reminder.id} className={`tau-reminder is-${reminder.type || 'info'}`}>
                  <span className="tau-reminder-icon">
                    <TeacherUiIcon name={REMINDER_ICON[reminder.type] || 'info'} size={18} />
                  </span>
                  <div className="tau-reminder-body">
                    <div className="tau-reminder-meta">
                      <span className="tau-reminder-category">{reminder.category}</span>
                      {reminder.count > 0 && <span className="tau-reminder-count">{reminder.count} ta</span>}
                    </div>
                    <strong>{reminder.title}</strong>
                    <p>{reminder.detail}</p>
                    {reminder.link && (
                      <Link to={reminder.link} className="tau-reminder-link">
                        {reminder.actionLabel || 'Batafsil'} <TeacherUiIcon name="arrow" size={13} />
                      </Link>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="tau-card tau-report-card" id="auto-report">
          <div className="tau-card-head">
            <div>
              <h2><TeacherUiIcon name="report" size={17} /> Avtomatik oylik hisobot</h2>
              <p>Darslar va o'quvchi natijalari asosida hisobotni avtomatik to'ldiradi</p>
            </div>
            <div className="tau-month-nav">
              <button
                type="button"
                className="tau-month-btn"
                onClick={() => shiftReportMonth(-1)}
                aria-label="Oldingi oy"
                disabled={Boolean(generating)}
              >
                <span className="tau-chevron-left"><TeacherUiIcon name="chevron" size={15} /></span>
              </button>
              <strong>{monthLabel}</strong>
              <button
                type="button"
                className="tau-month-btn"
                onClick={() => shiftReportMonth(1)}
                aria-label="Keyingi oy"
                disabled={Boolean(generating)}
              >
                <span className="tau-chevron-right"><TeacherUiIcon name="chevron" size={15} /></span>
              </button>
            </div>
          </div>

          <div className="tau-report-summary">
            <div className="tau-report-stat">
              <span className="tau-report-stat-value">{classes.length}</span>
              <span className="tau-report-stat-label">Sinflar</span>
            </div>
            <div className="tau-report-stat is-green">
              <span className="tau-report-stat-value">{submittedCount}</span>
              <span className="tau-report-stat-label">Tasdiqlangan</span>
            </div>
            <div className="tau-report-stat is-blue">
              <span className="tau-report-stat-value">{draftCount}</span>
              <span className="tau-report-stat-label">Qoralama</span>
            </div>
            <div className="tau-report-stat is-orange">
              <span className="tau-report-stat-value">{noneCount}</span>
              <span className="tau-report-stat-label">Yaratilmagan</span>
            </div>
          </div>

          {statusLoading ? (
            <div className="tau-loading"><span className="tau-spinner" /> Hisobotlar holati yuklanmoqda...</div>
          ) : classes.length === 0 ? (
            <div className="tau-empty">
              <span className="tau-empty-icon"><TeacherUiIcon name="report" size={22} /></span>
              <div>
                <strong>Sinf rahbari bo'lgan sinflar topilmadi</strong>
                <span>Oylik hisobotlar sinf rahbari bo'lgan sinflar uchun yaratiladi.</span>
              </div>
            </div>
          ) : (
            <div className="tau-report-list">
              {classes.map((cls) => {
                const meta = REPORT_STATUS[cls.status] || REPORT_STATUS.none;
                const isSubmitted = cls.status === 'submitted';
                const busy = generating === String(cls._id) || generating === 'all';
                return (
                  <div key={cls._id} className="tau-report-row">
                    <div className="tau-report-class">
                      <strong>{cls.name}</strong>
                      <span className={`tau-status is-${cls.status || 'none'}`}>
                        <TeacherUiIcon name={meta.icon} size={11} /> {meta.label}
                      </span>
                    </div>
                    <div className="tau-report-meta">
                      {cls.submittedAt && <span>Tasdiqlangan: {formatUzShortDate(cls.submittedAt)}</span>}
                      {!cls.submittedAt && cls.updatedAt && <span>Yangilangan: {formatUzShortDate(cls.updatedAt)}</span>}
                      {!cls.updatedAt && !cls.submittedAt && <span>Hali to'ldirilmagan</span>}
                    </div>
                    <button
                      type="button"
                      className={`tau-row-btn ${isSubmitted ? '' : 'is-primary'}`}
                      onClick={() => runAutoReport(String(cls._id))}
                      disabled={busy || isSubmitted}
                      title={isSubmitted ? "Tasdiqlangan hisobot o'zgartirilmaydi" : 'Hisobotni avtomatik to\'ldiradi'}
                    >
                      {busy && !isSubmitted ? (
                        <>To'ldirilmoqda...</>
                      ) : isSubmitted ? (
                        <><TeacherUiIcon name="check" size={13} /> Tasdiqlangan</>
                      ) : (
                        <><TeacherUiIcon name="sparkle" size={13} /> Avtomatik to'ldirish</>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {classes.length > 0 && (
            <div className="tau-report-actions">
              <button
                type="button"
                className="tau-auto-btn"
                onClick={() => runAutoReport('')}
                disabled={Boolean(generating) || classes.every((item) => item.status === 'submitted')}
              >
                <TeacherUiIcon name="sparkle" size={16} />
                {generating === 'all' ? 'Hisobotlar to\'ldirilmoqda...' : 'Barcha sinflar uchun avtomatik to\'ldirish'}
              </button>
              <span className="tau-report-hint">
                Hisobot «Qoralama» sifatida saqlanadi. Tekshirib, «Hisobotlar» bo'limida tasdiqlaysiz.
              </span>
            </div>
          )}

          {lastResult && (lastResult.generated?.length > 0 || lastResult.skipped?.length > 0) && (
            <div className="tau-result">
              {lastResult.generated?.length > 0 && (
                <div className="tau-result-block is-success">
                  <strong><TeacherUiIcon name="check" size={14} /> To'ldirilgan sinflar</strong>
                  <ul>
                    {lastResult.generated.map((item) => (
                      <li key={item.classId}>
                        {item.name} — {item.lessonsCount} dars, {item.studentsCount} o'quvchi
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {lastResult.skipped?.length > 0 && (
                <div className="tau-result-block is-skipped">
                  <strong><TeacherUiIcon name="info" size={14} /> O'tkazib yuborilganlar</strong>
                  <ul>
                    {lastResult.skipped.map((item) => (
                      <li key={`${item.classId}-${item.reason}`}>{item.name} — {item.reason}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="tau-card tau-repeat-card">
        <div className="tau-repeat-body">
          <span className="tau-repeat-icon"><TeacherUiIcon name="refresh" size={22} /></span>
          <div>
            <h2>Takrorlanuvchi topshiriqlar</h2>
            <p>
              Pro tarifda vazifa yaratishda uni haftalik takrorlanadigan qilib belgilashingiz mumkin —
              tizim keyingi haftalar uchun bir xil topshiriqlarni o'quvchilarga avtomatik yaratadi.
            </p>
          </div>
        </div>
        <Link to="/teacher/assignments" className="tau-repeat-link">
          Vazifalar bo'limiga o'tish <TeacherUiIcon name="arrow" size={14} />
        </Link>
      </section>
    </div>
  );
};

export default TeacherAutomation;
