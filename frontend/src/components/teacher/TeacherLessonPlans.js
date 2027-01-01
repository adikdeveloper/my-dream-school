import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import apiService from '../../services/apiService';
import { schoolDateKey } from '../../utils/schoolTime';
import {
  exportLessonPlansExcel,
  exportLessonPlansPdf,
  exportLessonPlansWord
} from '../../utils/exportDocs';
import ProModal from './ProModal';
import TeacherUiIcon from './TeacherUiIcon';
import './TeacherLessonPlans.css';
import './TeacherLessonPlansPro.css';

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktabr', 'Noyabr', 'Dekabr'
];

const WEEKDAYS_UZ = {
  Sunday: 'Yaksh',
  Monday: 'Dush',
  Tuesday: 'Sesh',
  Wednesday: 'Chor',
  Thursday: 'Pay',
  Friday: 'Juma',
  Saturday: 'Shan'
};

const formatDateKey = (dateKey) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return dateKey || '—';
  return `${match[3]}.${match[2]}.${match[1]}`;
};

const currentSchoolMonth = () => {
  const parts = schoolDateKey(new Date()).split('-').map(Number);
  return { year: parts[0], month: parts[1] };
};

const isItemComplete = (item) => Boolean(
  item && !item.isAbsent && String(item.topic || '').trim() && String(item.plan || '').trim()
);

const TeacherLessonPlans = ({
  embedded = false,
  onlyMissing = false,
  initialYear,
  initialMonth,
  onMissingChange = null,
  onSaved = null
}) => {
  const { user } = useAuth();
  const isPro = user?.plan === 'pro';
  const initial = useMemo(() => currentSchoolMonth(), []);
  const [year, setYear] = useState(Number(initialYear) || initial.year);
  const [month, setMonth] = useState(Number(initialMonth) || initial.month);
  const [overview, setOverview] = useState(null);
  const [classes, setClasses] = useState([]);
  const [classFilter, setClassFilter] = useState('');
  const [items, setItems] = useState([]);
  const [dirty, setDirty] = useState({});
  const [invalid, setInvalid] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [proModal, setProModal] = useState(null);
  const [showAiModal, setShowAiModal] = useState(false);
  const [aiForm, setAiForm] = useState({ classId: '', subjectId: '', theme: '', overwrite: false });
  const [aiError, setAiError] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  const onMissingChangeRef = useRef(onMissingChange);
  onMissingChangeRef.current = onMissingChange;

  const dirtyCount = useMemo(() => Object.keys(dirty).length, [dirty]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { year, month };
      if (classFilter) params.classId = classFilter;
      const data = await apiService.getTeacherLessonPlans(params);
      setOverview(data || null);
      setClasses(Array.isArray(data?.classes) ? data.classes : []);
      setItems((Array.isArray(data?.items) ? data.items : []).map((item) => ({
        ...item,
        topic: item.topic || '',
        plan: item.plan || '',
        homework: item.homework || ''
      })));
      setDirty({});
      setInvalid({});
    } catch (err) {
      setError(err?.response?.data?.message || "Dars rejalarini yuklashda xatolik yuz berdi");
      setOverview(null);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [year, month, classFilter]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview, reloadKey]);

  const todayKey = overview?.today || schoolDateKey(new Date());

  const missingItems = useMemo(
    () => items.filter((item) => !item.isAbsent && !isItemComplete(item)),
    [items]
  );

  const missingCount = missingItems.length;

  useEffect(() => {
    if (typeof onMissingChangeRef.current === 'function') {
      onMissingChangeRef.current(missingCount);
    }
  }, [missingCount]);

  const stats = useMemo(() => {
    const active = items.filter((item) => !item.isAbsent);
    return {
      total: active.length,
      completed: active.filter(isItemComplete).length,
      missing: active.filter((item) => !isItemComplete(item)).length,
      absent: items.length - active.length,
      shifted: active.filter((item) => item.shifted).length,
      substitution: active.filter((item) => item.isSubstitution).length
    };
  }, [items]);

  const visibleItems = useMemo(
    () => (onlyMissing ? missingItems : items),
    [onlyMissing, missingItems, items]
  );

  const canDiscard = () => {
    if (dirtyCount === 0) return true;
    return window.confirm("Saqlanmagan o'zgarishlar bor. Davom etilsinmi?");
  };

  const changeMonth = (offset) => {
    if (!canDiscard()) return;
    let nextMonth = month + offset;
    let nextYear = year;
    if (nextMonth < 1) { nextMonth = 12; nextYear -= 1; }
    if (nextMonth > 12) { nextMonth = 1; nextYear += 1; }
    setYear(nextYear);
    setMonth(nextMonth);
    setNotice(null);
  };

  const goToCurrentMonth = () => {
    if (!canDiscard()) return;
    const now = currentSchoolMonth();
    setYear(now.year);
    setMonth(now.month);
    setNotice(null);
  };

  const handleClassChange = (event) => {
    const next = event.target.value;
    if (next === classFilter) return;
    if (!canDiscard()) return;
    setClassFilter(next);
    setNotice(null);
  };

  const updateField = (slotKey, field, value) => {
    setItems((prev) => prev.map((item) => (
      item.slotKey === slotKey ? { ...item, [field]: value } : item
    )));
    setDirty((prev) => ({ ...prev, [slotKey]: true }));
    setInvalid((prev) => {
      if (!prev[slotKey]) return prev;
      const next = { ...prev };
      delete next[slotKey];
      return next;
    });
    setNotice(null);
  };

  const saveItems = async (keys) => {
    const keySet = new Set(keys);
    const target = items.filter((item) => keySet.has(item.slotKey) && !item.isAbsent);
    if (target.length === 0 || saving) return;

    const invalidKeys = {};
    for (const item of target) {
      if (!String(item.topic || '').trim() || !String(item.plan || '').trim()) {
        invalidKeys[item.slotKey] = true;
      }
    }
    if (Object.keys(invalidKeys).length > 0) {
      setInvalid((prev) => ({ ...prev, ...invalidKeys }));
      setNotice({ type: 'error', message: "Mavzu va dars rejasini to'ldirish majburiy" });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      const plans = target.map((item) => ({
        slotKey: item.slotKey,
        classId: item.classId,
        subjectId: item.subjectId,
        date: item.date,
        originalDate: item.originalDate || item.date,
        weekday: item.weekday || '',
        periodIndex: item.periodIndex ?? 0,
        startTime: item.startTime || '',
        endTime: item.endTime || '',
        topic: String(item.topic || '').trim(),
        plan: String(item.plan || '').trim(),
        homework: String(item.homework || '').trim(),
        isSubstitution: Boolean(item.isSubstitution)
      }));
      const response = await apiService.saveTeacherLessonPlan({ plans });
      const savedByKey = new Map(
        (Array.isArray(response?.plans) ? response.plans : []).map((plan) => [plan.slotKey, plan])
      );
      setItems((prev) => prev.map((item) => (
        savedByKey.has(item.slotKey)
          ? {
              ...item,
              topic: String(item.topic || '').trim(),
              plan: String(item.plan || '').trim(),
              homework: String(item.homework || '').trim(),
              saved: true,
              complete: true,
              updatedAt: savedByKey.get(item.slotKey)?.updatedAt || new Date().toISOString()
            }
          : item
      )));
      setDirty((prev) => {
        const next = { ...prev };
        keys.forEach((key) => delete next[key]);
        return next;
      });
      setNotice({ type: 'success', message: response?.message || 'Dars rejasi saqlandi' });
      if (typeof onSaved === 'function') onSaved(response);
      const remainingDirty = Object.keys(dirty).filter((key) => !keySet.has(key));
      if (remainingDirty.length === 0) {
        setReloadKey((key) => key + 1);
      }
    } catch (err) {
      setNotice({
        type: 'error',
        message: err?.response?.data?.message || "Dars rejalarini saqlashda xatolik yuz berdi"
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = () => {
    const keys = Object.keys(dirty);
    if (keys.length > 0) saveItems(keys);
  };

  const monthLabel = `${MONTHS_UZ[month - 1] || ''} ${year}`;

  // ---------- Pro: AI bilan to'ldirish va eksport ----------
  const aiSubjectOptions = useMemo(() => {
    const map = new Map();
    items.forEach((item) => {
      if (item.classId !== aiForm.classId || !item.subjectId) return;
      if (!map.has(item.subjectId)) map.set(item.subjectId, item.subjectName || 'Fan');
    });
    return [...map.entries()]
      .map(([_id, name]) => ({ _id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'uz'));
  }, [items, aiForm.classId]);

  const aiTargets = useMemo(() => (
    items.filter((item) => (
      !item.isAbsent &&
      item.classId === aiForm.classId &&
      item.subjectId === aiForm.subjectId &&
      (aiForm.overwrite || !isItemComplete(item))
    ))
  ), [items, aiForm]);

  const proLessonFeatures = [
    "AI dars rejasini kunlarga avtomatik to'ldirish (mavzu, reja, uyga vazifa)",
    "Word (.doc), Excel (.xls) va PDF ko'rinishida yuklab olish",
    "Bir necha oylik dars rejalarini tez tayyorlash",
    'Barcha Pro imkoniyatlari: chuqur analitika, avtomatlashtirish, 10 MB materiallar'
  ];

  const openLessonProModal = (kind) => {
    if (kind === 'export') {
      setProModal({
        title: 'Dars rejalarini eksport qilish — Pro tarifda',
        description: "Word, PDF va Excel formatlarida yuklab olish uchun Pro tarifga o'ting. To'lov faqat naqd pul orqali, direktor tasdig'idan keyin faollashadi.",
        features: [
          "Word (.doc) va Excel (.xls) fayllarni bir bosishda yuklab olish",
          'PDF sifatida chop etish / saqlash',
          "AI dars rejasi bilan birga eksport qilish",
          'Barcha Pro imkoniyatlari'
        ]
      });
      return;
    }
    setProModal({
      title: "AI bilan dars rejalarini to'ldirish — Pro tarifda",
      description: "Sinf va fanni tanlang — AI oy davomidagi darslarni kunlar bo'yicha ketma-ket to'ldiradi. To'lov faqat naqd pul orqali, direktor tasdig'idan keyin faollashadi.",
      features: proLessonFeatures
    });
  };

  const openAiModal = () => {
    if (!isPro) {
      openLessonProModal('ai');
      return;
    }
    const defaultClassId = classFilter || (classes[0]?._id || '');
    const subjectsInClass = [...new Set(
      items
        .filter((item) => item.classId === defaultClassId && item.subjectId)
        .map((item) => item.subjectId)
    )];
    setAiForm({
      classId: defaultClassId,
      subjectId: subjectsInClass.length === 1 ? subjectsInClass[0] : '',
      theme: '',
      overwrite: false
    });
    setAiError('');
    setShowAiModal(true);
  };

  const handleAiClassChange = (value) => {
    const subjectIds = [...new Set(
      items
        .filter((item) => item.classId === value && item.subjectId)
        .map((item) => item.subjectId)
    )];
    setAiForm((prev) => ({
      ...prev,
      classId: value,
      subjectId: subjectIds.length === 1 ? subjectIds[0] : ''
    }));
    setAiError('');
  };

  const handleAiGenerate = async () => {
    if (aiLoading) return;
    if (!aiForm.classId || !aiForm.subjectId) {
      setAiError('Sinf va fanni tanlang');
      return;
    }
    if (aiTargets.length === 0) {
      setAiError("Tanlangan sinf va fan bo'yicha to'ldiriladigan darslar topilmadi. Boshqa fan yoki «To'ldirilganlarni ham qayta yozish» ni tanlab ko'ring.");
      return;
    }

    setAiLoading(true);
    setAiError('');
    const updates = {};
    const targetCount = aiTargets.length;
    try {
      const chunkSize = 20;
      for (let start = 0; start < aiTargets.length; start += chunkSize) {
        const chunk = aiTargets.slice(start, start + chunkSize);
        const slots = chunk.map((item) => ({
          date: item.date,
          weekday: item.weekday || '',
          startTime: item.startTime || '',
          endTime: item.endTime || ''
        }));
        const data = await apiService.teacherAiGenerateLessonPlans({
          classId: aiForm.classId,
          subjectId: aiForm.subjectId,
          theme: aiForm.theme.trim(),
          slots
        });
        const lessons = Array.isArray(data?.lessons) ? data.lessons : [];
        chunk.forEach((item, index) => {
          const lesson = lessons[index] || lessons.find((entry) => entry?.date === item.date);
          if (!lesson) return;
          const topic = String(lesson.topic || '').trim();
          const plan = String(lesson.plan || '').trim();
          const homework = String(lesson.homework || '').trim();
          if (!topic && !plan && !homework) return;
          updates[item.slotKey] = { topic, plan, homework };
        });
      }

      const updatedKeys = Object.keys(updates);
      if (updatedKeys.length === 0) {
        setAiError("AI dars rejalarini yarata olmadi. Qayta urinib ko'ring.");
        return;
      }

      setItems((prev) => prev.map((item) => {
        const update = updates[item.slotKey];
        if (!update) return item;
        return {
          ...item,
          topic: update.topic || item.topic,
          plan: update.plan || item.plan,
          homework: update.homework || item.homework
        };
      }));
      setDirty((prev) => {
        const next = { ...prev };
        updatedKeys.forEach((key) => { next[key] = true; });
        return next;
      });
      setInvalid((prev) => {
        const next = { ...prev };
        updatedKeys.forEach((key) => { delete next[key]; });
        return next;
      });
      setShowAiModal(false);
      const notFilled = Math.max(0, targetCount - updatedKeys.length);
      setNotice({
        type: notFilled > 0 ? 'error' : 'success',
        message: notFilled > 0
          ? `${updatedKeys.length} ta dars rejasi to'ldirildi, ${notFilled} tasini AI yarata olmadi. Qolganlarini qayta urinib to'ldiring, so'ng «Hammasini saqlash» tugmasi bilan saqlang.`
          : `${updatedKeys.length} ta dars rejasi AI tomonidan to'ldirildi. Tekshirib chiqib, «Hammasini saqlash» tugmasi bilan saqlang.`
      });
    } catch (err) {
      if (err?.response?.data?.code === 'PRO_REQUIRED') {
        setShowAiModal(false);
        openLessonProModal('ai');
      } else {
        setAiError(err?.response?.data?.message || "AI bilan to'ldirishda xatolik yuz berdi. Qayta urinib ko'ring.");
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleExport = (format) => {
    if (!isPro) {
      openLessonProModal('export');
      return;
    }
    const exportable = visibleItems.filter((item) => !item.isAbsent);
    if (exportable.length === 0) {
      setNotice({ type: 'error', message: 'Eksport qilish uchun darslar topilmadi' });
      return;
    }
    const selectedClass = classes.find((cls) => String(cls._id) === String(classFilter));
    const payload = {
      items: exportable,
      monthLabel,
      className: selectedClass?.name || ''
    };

    let ok = false;
    if (format === 'word') ok = exportLessonPlansWord(payload);
    else if (format === 'excel') ok = exportLessonPlansExcel(payload);
    else if (format === 'pdf') ok = exportLessonPlansPdf(payload);

    if (!ok) {
      setNotice({
        type: 'error',
        message: format === 'pdf'
          ? "PDF oynasini ochib bo'lmadi. Brauzerda popup oynalarga ruxsat bering."
          : 'Eksport qilishda xatolik yuz berdi'
      });
      return;
    }
    setNotice({
      type: 'success',
      message: format === 'pdf'
        ? "PDF chop etish oynasi ochildi. «Saqlash» orqali PDF fayl qilib yuklab oling."
        : `${format === 'word' ? 'Word' : 'Excel'} fayl yuklab olindi.`
    });
  };

  // Modal ochiq bo'lganda Escape bilan yopish
  useEffect(() => {
    if (!showAiModal && !proModal) return undefined;
    const handleKey = (event) => {
      if (event.key !== 'Escape') return;
      if (proModal) setProModal(null);
      else if (showAiModal && !aiLoading) setShowAiModal(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [showAiModal, proModal, aiLoading]);
  const isCurrentMonth = (() => {
    const now = currentSchoolMonth();
    return now.year === year && now.month === month;
  })();

  const renderStatus = (item) => {
    if (item.isAbsent) {
      return <span className="tlp-badge tlp-badge-absent">Kelmagan</span>;
    }
    if (dirty[item.slotKey]) {
      return <span className="tlp-badge tlp-badge-dirty">Saqlanmagan</span>;
    }
    if (isItemComplete(item)) {
      return <span className="tlp-badge tlp-badge-done"><TeacherUiIcon name="check" size={12} /> To'ldirilgan</span>;
    }
    return <span className="tlp-badge tlp-badge-missing"><TeacherUiIcon name="warning" size={12} /> To'ldirilmagan</span>;
  };

  const renderTable = () => (
    <div className="tlp-table-wrap">
      <table className="tlp-table">
        <thead>
          <tr>
            <th className="tlp-col-num">№</th>
            <th className="tlp-col-date">Sana</th>
            <th className="tlp-col-class">Sinf</th>
            <th className="tlp-col-subject">Fan</th>
            <th className="tlp-col-time">Vaqt</th>
            <th className="tlp-col-topic">Mavzu *</th>
            <th className="tlp-col-plan">Dars rejasi *</th>
            <th className="tlp-col-hw">Uyga vazifa</th>
            <th className="tlp-col-status">Holat</th>
          </tr>
        </thead>
        <tbody>
          {visibleItems.length === 0 ? (
            <tr>
              <td colSpan={9} className="tlp-empty-cell">
                {onlyMissing
                  ? "Bu oy uchun to'ldirilmagan dars rejalari qolmadi."
                  : "Bu oy uchun darslar topilmadi."}
              </td>
            </tr>
          ) : visibleItems.map((item, index) => {
            const isAbsent = Boolean(item.isAbsent);
            const isDirty = Boolean(dirty[item.slotKey]);
            const isInvalid = Boolean(invalid[item.slotKey]);
            const isPastOrToday = item.date <= todayKey;
            const rowClass = [
              'tlp-row',
              isAbsent ? 'tlp-row-absent' : '',
              !isAbsent && isItemComplete(item) ? 'tlp-row-complete' : '',
              !isAbsent && !isItemComplete(item) ? 'tlp-row-missing' : '',
              isDirty ? 'tlp-row-dirty' : ''
            ].filter(Boolean).join(' ');

            const dateBadges = [];
            if (item.shifted && item.originalDate && item.originalDate !== item.date) {
              dateBadges.push(
                <span key="shift" className="tlp-tag tlp-tag-shift" title="Dars boshqa kunga ko'chirilgan">
                  <TeacherUiIcon name="swap" size={11} /> {formatDateKey(item.originalDate)} dan
                </span>
              );
            }
            if (item.isSubstitution) {
              dateBadges.push(
                <span key="sub" className="tlp-tag tlp-tag-sub" title="O'rinbosar sifatida o'tilgan dars">
                  O'rinbosar{item.substituteFor ? `: ${item.substituteFor}` : ''}
                </span>
              );
            }
            if (isAbsent) {
              dateBadges.push(
                <span key="absent" className="tlp-tag tlp-tag-absent">
                  O'qituvchi kelmagan{item.substituteName ? ` · ${item.substituteName}` : ''}
                </span>
              );
            }

            return (
              <tr key={item.slotKey} className={rowClass}>
                <td className="tlp-col-num">{index + 1}</td>
                <td className="tlp-col-date">
                  <div className="tlp-date-main">
                    {formatDateKey(item.date)}
                    <span className="tlp-weekday">{WEEKDAYS_UZ[item.weekday] || ''}</span>
                  </div>
                  {dateBadges.length > 0 && <div className="tlp-tags">{dateBadges}</div>}
                  {!isPastOrToday && !isAbsent && (
                    <div className="tlp-future-note">Kelgusi dars</div>
                  )}
                </td>
                <td className="tlp-col-class">{item.className || '—'}</td>
                <td className="tlp-col-subject">{item.subjectName || '—'}</td>
                <td className="tlp-col-time">
                  {item.startTime ? `${item.startTime}${item.endTime ? `–${item.endTime}` : ''}` : '—'}
                </td>
                <td className="tlp-col-topic">
                  {isAbsent ? (
                    <span className="tlp-absent-text">—</span>
                  ) : (
                    <input
                      type="text"
                      className={`tlp-input ${isInvalid ? 'tlp-input-invalid' : ''}`}
                      value={item.topic}
                      maxLength={300}
                      onChange={(event) => updateField(item.slotKey, 'topic', event.target.value)}
                      placeholder="Mavzu nomi..."
                      aria-label={`${item.className} ${item.subjectName} mavzusi`}
                    />
                  )}
                </td>
                <td className="tlp-col-plan">
                  {isAbsent ? (
                    <span className="tlp-absent-text tlp-strike">
                      Dars o'tkazilmadi — o'qituvchi kelmagan
                    </span>
                  ) : (
                    <textarea
                      className={`tlp-textarea ${isInvalid ? 'tlp-input-invalid' : ''}`}
                      rows={2}
                      value={item.plan}
                      maxLength={4000}
                      onChange={(event) => updateField(item.slotKey, 'plan', event.target.value)}
                      placeholder="Dars rejasi: maqsad, bosqichlar, topshiriqlar..."
                      aria-label={`${item.className} ${item.subjectName} dars rejasi`}
                    />
                  )}
                </td>
                <td className="tlp-col-hw">
                  {isAbsent ? (
                    <span className="tlp-absent-text">—</span>
                  ) : (
                    <input
                      type="text"
                      className="tlp-input"
                      value={item.homework}
                      maxLength={500}
                      onChange={(event) => updateField(item.slotKey, 'homework', event.target.value)}
                      placeholder="Uyga vazifa"
                      aria-label={`${item.className} ${item.subjectName} uyga vazifasi`}
                    />
                  )}
                </td>
                <td className="tlp-col-status">
                  <div className="tlp-status-cell">
                    {renderStatus(item)}
                    {!isAbsent && isDirty && (
                      <button
                        type="button"
                        className="tlp-btn tlp-btn-primary tlp-btn-sm"
                        disabled={saving}
                        onClick={() => saveItems([item.slotKey])}
                      >
                        <TeacherUiIcon name="save" size={13} /> Saqlash
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const header = (
    <div className="tlp-head">
      <div>
        <p className="tlp-eyebrow">Dars jarayoni</p>
        <h1 className="tlp-title">
          <TeacherUiIcon name="book" size={22} /> Dars rejalar
        </h1>
        <p className="tlp-subtitle">
          Har bir dars uchun mavzu va dars rejasini to'ldirish majburiy. O'rinbosarlik yoki boshqa kunga ko'chirilgan darslar avtomatik hisobga olinadi.
        </p>
      </div>
      <div className="tlp-head-chip">
        <TeacherUiIcon name="calendar" size={15} /> {monthLabel}
      </div>
    </div>
  );

  const toolbar = (
    <div className="tlp-toolbar">
      <div className="tlp-month-nav">
        <button type="button" className="tlp-nav-btn" onClick={() => changeMonth(-1)} aria-label="Oldingi oy">
          <span className="tlp-chevron-left"><TeacherUiIcon name="chevron" size={16} /></span>
        </button>
        <strong className="tlp-month-label">{monthLabel}</strong>
        <button type="button" className="tlp-nav-btn" onClick={() => changeMonth(1)} aria-label="Keyingi oy">
          <span className="tlp-chevron-right"><TeacherUiIcon name="chevron" size={16} /></span>
        </button>
        {!isCurrentMonth && (
          <button type="button" className="tlp-btn tlp-btn-ghost" onClick={goToCurrentMonth}>
            Joriy oy
          </button>
        )}
      </div>

      <div className="tlp-toolbar-right">
        {classes.length > 0 && (
          <label className="tlp-filter">
            <span>Sinf</span>
            <select value={classFilter} onChange={handleClassChange}>
              <option value="">Barcha sinflar</option>
              {classes.map((cls) => (
                <option key={cls._id} value={cls._id}>{cls.name}</option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="tlp-btn tlp-btn-pro"
          onClick={openAiModal}
          disabled={loading}
          title="AI dars rejalarini kunlarga avtomatik to'ldiradi"
        >
          <TeacherUiIcon name="sparkle" size={15} />
          AI bilan to'ldirish
          {!isPro && <span className="tlp-pro-tag">Pro</span>}
        </button>
        <div className="tlp-export-group" role="group" aria-label="Dars rejalarini eksport qilish">
          <span className="tlp-export-label">
            Eksport {!isPro && <span className="tlp-pro-tag">Pro</span>}
          </span>
          {[
            { key: 'word', label: 'Word' },
            { key: 'pdf', label: 'PDF' },
            { key: 'excel', label: 'Excel' }
          ].map((format) => (
            <button
              key={format.key}
              type="button"
              className="tlp-btn tlp-btn-export"
              onClick={() => handleExport(format.key)}
              disabled={loading}
              title={`${format.label} formatida yuklab olish`}
            >
              <TeacherUiIcon name={isPro ? 'download' : 'lock'} size={13} />
              {format.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="tlp-btn tlp-btn-ghost"
          onClick={() => { if (canDiscard()) setReloadKey((key) => key + 1); }}
          disabled={loading}
          title="Yangilash"
        >
          <TeacherUiIcon name="refresh" size={15} /> Yangilash
        </button>
        {dirtyCount > 0 && (
          <button
            type="button"
            className="tlp-btn tlp-btn-primary"
            onClick={handleSaveAll}
            disabled={saving}
          >
            <TeacherUiIcon name="save" size={15} />
            {saving ? 'Saqlanmoqda...' : `Hammasini saqlash (${dirtyCount})`}
          </button>
        )}
      </div>
    </div>
  );

  const statsRow = overview && (
    <div className="tlp-stats">
      <div className="tlp-stat">
        <span className="tlp-stat-label">Jami darslar</span>
        <strong>{stats.total}</strong>
      </div>
      <div className="tlp-stat tlp-stat-done">
        <span className="tlp-stat-label">To'ldirilgan</span>
        <strong>{stats.completed}</strong>
      </div>
      <div className="tlp-stat tlp-stat-missing">
        <span className="tlp-stat-label">To'ldirilmagan</span>
        <strong>{stats.missing}</strong>
      </div>
      {stats.shifted > 0 && (
        <div className="tlp-stat tlp-stat-shift">
          <span className="tlp-stat-label">Sana ko'chgan</span>
          <strong>{stats.shifted}</strong>
        </div>
      )}
      {stats.substitution > 0 && (
        <div className="tlp-stat tlp-stat-sub">
          <span className="tlp-stat-label">O'rinbosarlik</span>
          <strong>{stats.substitution}</strong>
        </div>
      )}
      {stats.absent > 0 && (
        <div className="tlp-stat tlp-stat-absent">
          <span className="tlp-stat-label">Kelmagan kunlar</span>
          <strong>{stats.absent}</strong>
        </div>
      )}
    </div>
  );

  return (
    <div className={`tlp-wrap ${embedded ? 'tlp-embedded' : ''}`}>
      {!embedded && header}
      {!embedded && (
        <div className="tlp-guide">
          <strong>Qanday to'ldiriladi?</strong>
          <ol>
            <li>Jadvaldagi har bir dars uchun <b>Mavzu</b> va <b>Dars rejasini</b> yozing.</li>
            <li>Qator oxiridagi <b>Saqlash</b> yoki yuqoridagi <b>Hammasini saqlash</b> tugmasini bosing.</li>
            <li>Sana boshqa kunga o'tsa (almashtirish, ta'til va h.k.) reja avtomatik yangi sanaga birga ko'chadi.</li>
            <li>O'qituvchi kelmagan kunlar qizil chizilgan holda ko'rsatiladi.</li>
          </ol>
        </div>
      )}

      {toolbar}
      {statsRow}

      {notice && (
        <div className={`tlp-notice tlp-notice-${notice.type}`}>
          <TeacherUiIcon name={notice.type === 'success' ? 'check' : 'warning'} size={16} />
          <span>{notice.message}</span>
        </div>
      )}

      {error && (
        <div className="tlp-notice tlp-notice-error">
          <TeacherUiIcon name="warning" size={16} />
          <span>{error}</span>
          <button type="button" className="tlp-link-btn" onClick={() => setReloadKey((key) => key + 1)}>
            Qayta urinish
          </button>
        </div>
      )}

      {loading ? (
        <div className="tlp-loading">Dars rejalar yuklanmoqda...</div>
      ) : (
        renderTable()
      )}

      {proModal && (
        <ProModal
          onClose={() => setProModal(null)}
          title={proModal.title}
          description={proModal.description}
          features={proModal.features}
        />
      )}

      {showAiModal && (
        <div
          className="tlp-modal-overlay"
          role="presentation"
          onClick={() => { if (!aiLoading) setShowAiModal(false); }}
        >
          <div
            className="tlp-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tlp-ai-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tlp-modal-head">
              <div>
                <p className="tlp-eyebrow">Pro imkoniyat</p>
                <h2 id="tlp-ai-title" className="tlp-modal-title">
                  <TeacherUiIcon name="sparkle" size={18} /> AI bilan dars rejalarini to'ldirish
                </h2>
              </div>
              <button
                type="button"
                className="tlp-modal-close"
                onClick={() => setShowAiModal(false)}
                disabled={aiLoading}
                aria-label="Yopish"
              >
                <TeacherUiIcon name="close" size={18} />
              </button>
            </div>

            <p className="tlp-modal-desc">
              Sinf va fanni tanlang — AI oy davomidagi darslarni kunlar bo'yicha ketma-ketlikda tahlil qilib,
              mavzu, dars rejasi va uyga vazifani avtomatik yozib chiqadi. Natijani tekshirib, saqlaysiz.
            </p>

            <div className="tlp-ai-grid">
              <label className="tlp-field">
                <span>Sinf</span>
                <select
                  value={aiForm.classId}
                  onChange={(e) => handleAiClassChange(e.target.value)}
                  disabled={aiLoading}
                >
                  <option value="">Sinf tanlang</option>
                  {classes.map((cls) => (
                    <option key={cls._id} value={cls._id}>{cls.name}</option>
                  ))}
                </select>
              </label>
              <label className="tlp-field">
                <span>Fan</span>
                <select
                  value={aiForm.subjectId}
                  onChange={(e) => {
                    setAiForm((prev) => ({ ...prev, subjectId: e.target.value }));
                    setAiError('');
                  }}
                  disabled={aiLoading || !aiForm.classId}
                >
                  <option value="">Fan tanlang</option>
                  {aiSubjectOptions.map((subject) => (
                    <option key={subject._id} value={subject._id}>{subject.name}</option>
                  ))}
                </select>
              </label>
            </div>

            <label className="tlp-field">
              <span>Oylik mavzu / yo'nalish (ixtiyoriy)</span>
              <input
                type="text"
                value={aiForm.theme}
                onChange={(e) => setAiForm((prev) => ({ ...prev, theme: e.target.value }))}
                placeholder="Masalan: Algebra — chiziqli tenglamalar"
                maxLength={600}
                disabled={aiLoading}
              />
            </label>

            <label className="tlp-ai-check">
              <input
                type="checkbox"
                checked={aiForm.overwrite}
                onChange={(e) => setAiForm((prev) => ({ ...prev, overwrite: e.target.checked }))}
                disabled={aiLoading}
              />
              <span>To'ldirilgan darslarni ham qayta yozish</span>
            </label>

            <div className="tlp-ai-count">
              <TeacherUiIcon name="lightbulb" size={15} />
              <span>
                To'ldiriladigan darslar: <strong>{aiTargets.length} ta</strong>
                {aiTargets.length > 20 && ` (${Math.ceil(aiTargets.length / 20)} ta bosqichda bajariladi)`}
              </span>
            </div>

            {aiError && (
              <div className="tlp-ai-error">
                <TeacherUiIcon name="warning" size={15} /> {aiError}
              </div>
            )}

            <div className="tlp-modal-actions">
              <button
                type="button"
                className="tlp-btn"
                onClick={() => setShowAiModal(false)}
                disabled={aiLoading}
              >
                Bekor qilish
              </button>
              <button
                type="button"
                className="tlp-btn tlp-btn-pro-solid"
                onClick={handleAiGenerate}
                disabled={aiLoading || aiTargets.length === 0}
              >
                <TeacherUiIcon name="sparkle" size={15} />
                {aiLoading ? "AI yozmoqda..." : `${aiTargets.length} ta darsni to'ldirish`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeacherLessonPlans;
