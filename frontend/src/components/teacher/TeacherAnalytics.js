import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import apiService from '../../services/apiService';
import ProGate from './ProGate';
import TeacherUiIcon from './TeacherUiIcon';
import './TeacherAnalytics.css';

const DAY_OPTIONS = [
  { value: 30, label: "Oxirgi 30 kun" },
  { value: 90, label: "Oxirgi 3 oy" },
  { value: 180, label: "Oxirgi 6 oy" }
];

const fmtPercent = (value) => (
  value === null || value === undefined || Number.isNaN(Number(value))
    ? '—'
    : `${Math.round(Number(value) * 10) / 10}%`
);

const fmtTrend = (value) => {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  const num = Math.round(Number(value) * 10) / 10;
  if (num === 0) return { text: "O'zgarishsiz", className: 'is-flat' };
  if (num > 0) return { text: `+${num}%`, className: 'is-up' };
  return { text: `${num}%`, className: 'is-down' };
};

const riskLabel = (level) => {
  if (level === 'high') return 'Yuqori xavf';
  if (level === 'medium') return "O'rtacha xavf";
  return 'Barqaror';
};

const TeacherAnalytics = () => {
  const { user } = useAuth();
  const isPro = user?.plan === 'pro';

  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [days, setDays] = useState(90);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAnalytics = useCallback(async () => {
    if (!isPro) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const params = { days };
      if (classId) params.classId = classId;
      if (subjectId) params.subjectId = subjectId;
      const result = await apiService.getProAnalytics(params);
      setData(result || null);
    } catch (err) {
      setError(err?.response?.data?.message || "Tahlil ma'lumotlarini yuklashda xatolik yuz berdi");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [isPro, classId, subjectId, days]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const summary = data?.summary || {};
  const students = useMemo(() => (Array.isArray(data?.students) ? data.students : []), [data]);
  const riskStudents = useMemo(
    () => students.filter((student) => student.riskLevel !== 'none'),
    [students]
  );
  const topStudents = useMemo(
    () => students
      .filter((student) => student.average !== null)
      .slice()
      .sort((a, b) => b.average - a.average)
      .slice(0, 5),
    [students]
  );
  const maxTrendAverage = useMemo(() => {
    const values = (data?.trend || []).map((item) => item.average).filter((value) => value !== null);
    return values.length ? Math.max(...values) : 100;
  }, [data]);

  if (!isPro) {
    return (
      <div className="ta-page">
        <header className="ta-head">
          <div>
            <p className="ta-eyebrow"><TeacherUiIcon name="sparkle" size={12} /> Pro imkoniyat</p>
            <h1 className="ta-title">Chuqur analitika</h1>
            <p className="ta-subtitle">
              O'quvchilar o'sish dinamikasi, xavf guruhi, davomat va baho bog'liqligi hamda sinflar qiyosiy tahlili.
            </p>
          </div>
        </header>
        <ProGate
          title="Chuqur analitika — Pro tarifda"
          description="O'quvchilar natijalarini chuqur tahlil qiling: kim rivojlanyapti, kim xavf guruhi da, davomat baholarga qanday ta'sir qilyapti — barchasi bir joyda."
          features={[
            "Har bir o'quvchi bo'yicha o'sish dinamikasi va prognoz",
            '«Xavf guruhi» — natijasi va davomati pasayayotgan o\'quvchilar',
            "Davomat va baho bog'liqligi tahlili",
            "Sinflar va fanlar bo'yicha qiyosiy statistika",
            "Ma'lumotlarga asoslangan AI tavsiyalar"
          ]}
        />
      </div>
    );
  }

  return (
    <div className="ta-page">
      <header className="ta-head">
        <div>
          <p className="ta-eyebrow"><TeacherUiIcon name="sparkle" size={12} /> Pro imkoniyat</p>
          <h1 className="ta-title">Chuqur analitika</h1>
          <p className="ta-subtitle">
            O'quvchilar natijalari, davomat va sinflar qiyosiy tahlili. Ma'lumotlarga asoslangan tavsiyalar bilan.
          </p>
        </div>
        <span className="ta-period-chip">
          <TeacherUiIcon name="calendar" size={14} />
          {data?.period?.from} — {data?.period?.to}
        </span>
      </header>

      <div className="ta-toolbar">
        <label className="ta-filter">
          <span>Sinf</span>
          <select value={classId} onChange={(e) => { setClassId(e.target.value); setSubjectId(''); }}>
            <option value="">Barcha sinflar</option>
            {(data?.scope?.classes || []).map((cls) => (
              <option key={cls._id} value={cls._id}>{cls.name}</option>
            ))}
          </select>
        </label>
        <label className="ta-filter">
          <span>Fan</span>
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            <option value="">Barcha fanlar</option>
            {(data?.scope?.subjects || []).map((subject) => (
              <option key={subject._id} value={subject._id}>{subject.name}</option>
            ))}
          </select>
        </label>
        <label className="ta-filter">
          <span>Davr</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <button type="button" className="ta-refresh" onClick={loadAnalytics} disabled={loading}>
          <TeacherUiIcon name="refresh" size={15} /> Yangilash
        </button>
      </div>

      {error && (
        <div className="ta-alert">
          <TeacherUiIcon name="warning" size={16} /> {error}
        </div>
      )}

      {loading ? (
        <div className="ta-loading"><span className="ta-spinner" /> Tahlil hisoblanmoqda...</div>
      ) : !data ? null : (
        <>
          <div className="ta-kpis">
            <div className="ta-kpi">
              <span className="ta-kpi-icon is-blue"><TeacherUiIcon name="report" size={18} /></span>
              <div>
                <span className="ta-kpi-label">O'rtacha ball</span>
                <strong className="ta-kpi-value">{fmtPercent(summary.average)}</strong>
                {fmtTrend(summary.trend) && (
                  <span className={`ta-kpi-trend ${fmtTrend(summary.trend).className}`}>
                    {fmtTrend(summary.trend).text} davr ichida
                  </span>
                )}
              </div>
            </div>
            <div className="ta-kpi">
              <span className="ta-kpi-icon is-green"><TeacherUiIcon name="check" size={18} /></span>
              <div>
                <span className="ta-kpi-label">O'rtacha davomat</span>
                <strong className="ta-kpi-value">{fmtPercent(summary.attendanceRate)}</strong>
                <span className="ta-kpi-hint">Barcha o'quvchilar bo'yicha</span>
              </div>
            </div>
            <div className={`ta-kpi ${summary.riskCount > 0 ? 'is-warning' : ''}`}>
              <span className="ta-kpi-icon is-orange"><TeacherUiIcon name="warning" size={18} /></span>
              <div>
                <span className="ta-kpi-label">Xavf guruhi</span>
                <strong className="ta-kpi-value">{summary.riskCount ?? 0} ta</strong>
                <span className="ta-kpi-hint">Qo'shimcha e'tibor talab qiladi</span>
              </div>
            </div>
            <div className="ta-kpi">
              <span className="ta-kpi-icon is-gold"><TeacherUiIcon name="users" size={18} /></span>
              <div>
                <span className="ta-kpi-label">O'quvchilar</span>
                <strong className="ta-kpi-value">{summary.studentsCount ?? 0} ta</strong>
                <span className="ta-kpi-hint">{summary.gradesCount || 0} ta baho tahlil qilindi</span>
              </div>
            </div>
          </div>

          <div className="ta-grid-2">
            <section className="ta-card">
              <div className="ta-card-head">
                <div>
                  <h2>Sinflar qiyosi</h2>
                  <p>O'rtacha ball va xavf guruhi bo'yicha taqqoslash</p>
                </div>
                <span className="ta-card-icon"><TeacherUiIcon name="grid" size={16} /></span>
              </div>
              {(data.classes || []).length === 0 ? (
                <div className="ta-empty">Sinflar topilmadi</div>
              ) : (
                <div className="ta-class-list">
                  {data.classes.map((cls) => (
                    <div key={cls._id} className="ta-class-row">
                      <div className="ta-class-top">
                        <strong>{cls.name}</strong>
                        <span>{fmtPercent(cls.average)}</span>
                      </div>
                      <div className="ta-bar">
                        <span
                          className={`ta-bar-fill ${cls.average !== null && cls.average < 60 ? 'is-danger' : ''}`}
                          style={{ width: `${Math.max(0, Math.min(100, cls.average || 0))}%` }}
                        />
                      </div>
                      <div className="ta-class-meta">
                        <span>{cls.studentsCount} o'quvchi</span>
                        <span>Davomat: {fmtPercent(cls.attendanceRate)}</span>
                        {cls.riskCount > 0 && <span className="ta-danger-text">{cls.riskCount} xavfda</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="ta-card">
              <div className="ta-card-head">
                <div>
                  <h2>O'sish dinamikasi</h2>
                  <p>Oxirgi 8 haftalik o'rtacha natija</p>
                </div>
                <span className="ta-card-icon"><TeacherUiIcon name="report" size={16} /></span>
              </div>
              {(data.trend || []).length === 0 ? (
                <div className="ta-empty">Ma'lumot yo'q</div>
              ) : (
                <div className="ta-trend-chart">
                  {data.trend.map((item, index) => {
                    const height = item.average === null
                      ? 4
                      : Math.max(6, Math.round((item.average / Math.max(maxTrendAverage, 100)) * 100));
                    return (
                      <div key={`${item.label}-${index}`} className="ta-trend-col" title={item.average === null ? "Ma'lumot yo'q" : `${item.label}: ${fmtPercent(item.average)}`}>
                        <span className="ta-trend-value">{item.average === null ? '—' : Math.round(item.average)}</span>
                        <div className="ta-trend-bar-wrap">
                          <span
                            className={`ta-trend-bar ${item.average !== null && item.average < 60 ? 'is-danger' : ''}`}
                            style={{ height: `${height}%` }}
                          />
                        </div>
                        <span className="ta-trend-label">{item.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="ta-grid-2">
            <section className="ta-card">
              <div className="ta-card-head">
                <div>
                  <h2>Fanlar kesimida</h2>
                  <p>Eng past natijadan yuqoriga qarab</p>
                </div>
                <span className="ta-card-icon"><TeacherUiIcon name="book" size={16} /></span>
              </div>
              {(data.subjects || []).length === 0 ? (
                <div className="ta-empty">Baholar hali kiritilmagan</div>
              ) : (
                <div className="ta-subject-list">
                  {data.subjects.map((subject) => (
                    <div key={subject._id} className="ta-subject-row">
                      <div className="ta-subject-top">
                        <strong>{subject.name}</strong>
                        <span className={subject.average !== null && subject.average < 60 ? 'ta-danger-text' : ''}>
                          {fmtPercent(subject.average)}
                        </span>
                      </div>
                      <div className="ta-bar">
                        <span
                          className={`ta-bar-fill is-subject ${subject.average !== null && subject.average < 60 ? 'is-danger' : ''}`}
                          style={{ width: `${Math.max(0, Math.min(100, subject.average || 0))}%` }}
                        />
                      </div>
                      <span className="ta-subject-count">{subject.gradesCount} ta baho</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="ta-correlation">
                <span className="ta-correlation-icon"><TeacherUiIcon name="sparkle" size={16} /></span>
                <div>
                  <span>Davomat va baho bog'liqligi</span>
                  <strong>
                    {data.correlation?.value === null || data.correlation?.value === undefined
                      ? "Ma'lumot yetarli emas"
                      : `${data.correlation.value} — ${data.correlation.label}`}
                  </strong>
                </div>
              </div>
            </section>

            <section className="ta-card ta-insights-card">
              <div className="ta-card-head">
                <div>
                  <h2>AI tavsiyalar</h2>
                  <p>Ma'lumotlaringiz asosida avtomatik xulosalar</p>
                </div>
                <span className="ta-card-icon is-gold"><TeacherUiIcon name="sparkle" size={16} /></span>
              </div>
              <ul className="ta-insights">
                {(data.insights || []).map((insight, index) => (
                  <li key={index}>
                    <span className="ta-insight-num">{index + 1}</span>
                    <span>{insight}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="ta-card">
            <div className="ta-card-head">
              <div>
                <h2>Xavf guruhi</h2>
                <p>Natijasi yoki davomati bo'yicha qo'shimcha e'tibor talab qiladigan o'quvchilar</p>
              </div>
              <span className="ta-count-pill">{riskStudents.length} ta</span>
            </div>
            {riskStudents.length === 0 ? (
              <div className="ta-empty ta-empty-success">
                <TeacherUiIcon name="check" size={18} /> Xavf guruhida o'quvchilar yo'q — barchasi barqaror!
              </div>
            ) : (
              <div className="ta-table-wrap">
                <table className="ta-table">
                  <thead>
                    <tr>
                      <th>O'quvchi</th>
                      <th>Sinf</th>
                      <th>O'rtacha</th>
                      <th>Dinamika</th>
                      <th>Davomat</th>
                      <th>Sabablar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {riskStudents.map((student) => {
                      const trend = fmtTrend(student.trend);
                      return (
                        <tr key={student._id}>
                          <td>
                            <strong>{student.name}</strong>
                            <span className={`ta-risk-tag is-${student.riskLevel}`}>
                              {riskLabel(student.riskLevel)}
                            </span>
                          </td>
                          <td>{student.className || '—'}</td>
                          <td className={student.average !== null && student.average < 60 ? 'ta-danger-text' : ''}>
                            {fmtPercent(student.average)}
                          </td>
                          <td>
                            {trend ? (
                              <span className={`ta-trend-pill ${trend.className}`}>{trend.text}</span>
                            ) : '—'}
                          </td>
                          <td className={student.attendanceRate !== null && student.attendanceRate < 80 ? 'ta-danger-text' : ''}>
                            {fmtPercent(student.attendanceRate)}
                          </td>
                          <td>
                            <div className="ta-reasons">
                              {(student.reasons || []).map((reason) => (
                                <span key={reason}>{reason}</span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {topStudents.length > 0 && (
            <section className="ta-card">
              <div className="ta-card-head">
                <div>
                  <h2>Eng yaxshi natijalar</h2>
                  <p>O'rtacha ball bo'yicha yetakchi o'quvchilar</p>
                </div>
                <span className="ta-card-icon is-gold"><TeacherUiIcon name="star" size={16} /></span>
              </div>
              <div className="ta-top-grid">
                {topStudents.map((student, index) => (
                  <div key={student._id} className="ta-top-item">
                    <span className={`ta-top-rank ${index === 0 ? 'is-first' : ''}`}>{index + 1}</span>
                    <div className="ta-top-info">
                      <strong>{student.name}</strong>
                      <span>{student.className || '—'}</span>
                    </div>
                    <span className="ta-top-score">{fmtPercent(student.average)}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

export default TeacherAnalytics;
