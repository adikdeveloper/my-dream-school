import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import apiService from '../../services/apiService';
import TeacherUiIcon from './TeacherUiIcon';
import TeacherLessonPlans from './TeacherLessonPlans';
import './TeacherAlerts.css';

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktabr', 'Noyabr', 'Dekabr'
];

const formatDeadline = (dateKey) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return dateKey || '';
  return `${match[3]}.${match[2]}.${match[1]}`;
};

const TeacherAlerts = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [pendingReports, setPendingReports] = useState([]);
  const [lessonState, setLessonState] = useState({
    year: null,
    month: null,
    missing: 0
  });
  const [modal, setModal] = useState(null); // 'report' | 'lessons' | null

  useEffect(() => {
    let cancelled = false;

    const loadAlerts = async () => {
      try {
        const [reportResult, planResult] = await Promise.allSettled([
          apiService.getTeacherPendingReports(),
          apiService.getTeacherLessonPlans()
        ]);
        if (cancelled) return;

        const reports = reportResult.status === 'fulfilled'
          ? (Array.isArray(reportResult.value?.pending) ? reportResult.value.pending : [])
          : [];

        let year = null;
        let month = null;
        let missing = 0;
        if (planResult.status === 'fulfilled') {
          const data = planResult.value || {};
          const items = Array.isArray(data.items) ? data.items : [];
          year = data.year || null;
          month = data.month || null;
          missing = items.filter((item) => (
            !item.isAbsent &&
            !(String(item.topic || '').trim() && String(item.plan || '').trim())
          )).length;
        }

        setPendingReports(reports);
        setLessonState({ year, month, missing });

        if (reports.length > 0) setModal('report');
        else if (missing > 0) setModal('lessons');
      } catch (error) {
        // Ogohlantirishlar yuklanmasa sahifani bloklamaymiz.
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadAlerts();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!modal) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (event) => {
      if (event.key === 'Escape') setModal(null);
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKey);
    };
  }, [modal]);

  const handleMissingChange = useCallback((count) => {
    setLessonState((prev) => (prev.missing === count ? prev : { ...prev, missing: count }));
  }, []);

  const closeReportModal = () => {
    if (lessonState.missing > 0) setModal('lessons');
    else setModal(null);
  };

  const goToReports = () => {
    setModal(null);
    navigate('/teacher/reports');
  };

  const goToLessonPlans = () => {
    setModal(null);
    navigate('/teacher/lesson-plans');
  };

  if (loading || !modal) return null;

  return (
    <div className="ta-overlay" role="presentation">
      {modal === 'report' && (
        <div
          className="ta-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ta-report-title"
        >
          <div className="ta-head">
            <div className="ta-head-row">
              <span className="ta-icon ta-icon-warn"><TeacherUiIcon name="warning" size={20} /></span>
              <div>
                <h2 className="ta-title" id="ta-report-title">Hisobot topshirish kerak!</h2>
                <p className="ta-subtitle">
                  Oyning oxirgi sanasigacha quyidagi sinflar uchun oylik hisobot topshirilmadi.
                  Iltimos, hisobotni to'ldirib yuboring.
                </p>
              </div>
            </div>
            <button type="button" className="ta-close" onClick={closeReportModal} aria-label="Yopish">
              <TeacherUiIcon name="close" size={18} />
            </button>
          </div>

          <div className="ta-report-list">
            {pendingReports.map((item) => {
              const daysLeft = Number.isFinite(Number(item.daysLeft)) ? Number(item.daysLeft) : null;
              const isOverdue = Boolean(item.isOverdue) || (daysLeft !== null && daysLeft < 0);
              const isToday = daysLeft === 0;
              return (
                <div className="ta-report-item" key={`${item.classId}|${item.year}|${item.month}`}>
                  <div className="ta-report-main">
                    <strong>{item.className}</strong>
                    <span>{MONTHS_UZ[item.month - 1]} {item.year} oyi hisoboti</span>
                  </div>
                  <div className="ta-report-meta">
                    <span className="ta-deadline">Oxirgi muddat: {formatDeadline(item.deadline)}</span>
                    {isOverdue ? (
                      <span className="ta-chip ta-chip-red">Muddati o'tgan</span>
                    ) : isToday ? (
                      <span className="ta-chip ta-chip-amber">Bugun oxirgi kun</span>
                    ) : daysLeft !== null ? (
                      <span className="ta-chip ta-chip-amber">{daysLeft} kun qoldi</span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="ta-actions">
            <button type="button" className="ta-btn ta-btn-ghost" onClick={closeReportModal}>
              Keyinroq
            </button>
            <button type="button" className="ta-btn ta-btn-primary" onClick={goToReports}>
              <TeacherUiIcon name="report" size={16} /> Hisobot topshirish
            </button>
          </div>
        </div>
      )}

      {modal === 'lessons' && (
        <div
          className="ta-modal ta-modal-wide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ta-lessons-title"
        >
          <div className="ta-head">
            <div className="ta-head-row">
              <span className="ta-icon ta-icon-warn"><TeacherUiIcon name="book" size={20} /></span>
              <div>
                <h2 className="ta-title" id="ta-lessons-title">Dars rejalar to'ldirilmagan!</h2>
                <p className="ta-subtitle">
                  {lessonState.missing > 0
                    ? `${lessonState.missing} ta dars uchun mavzu va dars rejasi kiritilmagan. Quyidagi jadvalni to'ldirib, saqlang.`
                    : "Barcha dars rejalari to'ldirildi. Rahmat!"}
                </p>
              </div>
            </div>
            <button type="button" className="ta-close" onClick={() => setModal(null)} aria-label="Yopish">
              <TeacherUiIcon name="close" size={18} />
            </button>
          </div>

          <div className="ta-lessons-body">
            <TeacherLessonPlans
              embedded
              onlyMissing
              initialYear={lessonState.year || undefined}
              initialMonth={lessonState.month || undefined}
              onMissingChange={handleMissingChange}
            />
          </div>

          <div className="ta-actions">
            <button type="button" className="ta-btn ta-btn-ghost" onClick={goToLessonPlans}>
              Barcha dars rejalar
            </button>
            <button type="button" className="ta-btn ta-btn-primary" onClick={() => setModal(null)}>
              Yopish
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeacherAlerts;
