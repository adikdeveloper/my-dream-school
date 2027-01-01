import React, { useCallback, useEffect, useMemo, useState } from 'react';
import apiService from '../../services/apiService';
import { formatUzLongDate } from '../../utils/uzDate';
import { PRO_PLAN_PRICE_LABEL, PRO_PLAN_PERIOD_LABEL, getProPackage } from '../../utils/tariff';
import TeacherUiIcon from '../teacher/TeacherUiIcon';
import './TariffRequests.css';

const STATUS_META = {
  pending: { label: 'Kutilmoqda', className: 'is-pending' },
  approved: { label: 'Tasdiqlangan', className: 'is-approved' },
  rejected: { label: 'Rad etilgan', className: 'is-rejected' }
};

const ROLE_LABEL = {
  admin: 'Admin',
  director: 'Direktor',
  teacher: "O'qituvchi",
  student: "O'quvchi",
  supervisor: 'Nazoratchi',
  accountant: 'Hisobchi',
  hr: 'HR',
  reception: 'Resepshen',
  callcenter: 'Call-center'
};

const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const datePart = formatUzLongDate(date, { year: true });
  const timePart = date.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
  return `${datePart}, ${timePart}`;
};

const fullNameOf = (request) => {
  const u = request?.user || {};
  return `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.phone || 'Foydalanuvchi';
};

const initialsOf = (request) => {
  const u = request?.user || {};
  const initials = `${u.firstName?.[0] || ''}${u.lastName?.[0] || ''}`.toUpperCase();
  return initials || '?';
};

const TariffRequests = () => {
  const [requests, setRequests] = useState([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [filter, setFilter] = useState('pending');
  const [search, setSearch] = useState('');

  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewAction, setReviewAction] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState('');

  const loadRequests = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError('');
      const data = await apiService.getTariffRequests();
      setRequests(Array.isArray(data?.requests) ? data.requests : []);
      if (data?.counts) {
        setCounts({
          pending: data.counts.pending || 0,
          approved: data.counts.approved || 0,
          rejected: data.counts.rejected || 0,
          total: data.counts.total || 0
        });
      }
    } catch (err) {
      if (!silent) {
        setError(err?.response?.data?.message || "Arizalarni yuklashda xatolik yuz berdi");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
    const timer = setInterval(() => loadRequests(true), 20000);
    return () => clearInterval(timer);
  }, [loadRequests]);

  useEffect(() => {
    if (!success) return undefined;
    const timer = setTimeout(() => setSuccess(''), 7000);
    return () => clearTimeout(timer);
  }, [success]);

  useEffect(() => {
    if (!reviewTarget) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape' && !reviewing) setReviewTarget(null);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [reviewTarget, reviewing]);

  const filtered = useMemo(() => {
    let list = requests;
    if (filter !== 'all') {
      list = list.filter((r) => r.status === filter);
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((r) => {
        const u = r.user || {};
        const text = `${u.firstName || ''} ${u.lastName || ''} ${u.phone || ''} ${r.phone || ''}`.toLowerCase();
        return text.includes(q);
      });
    }
    return list;
  }, [requests, filter, search]);

  const openReview = (request, action) => {
    setReviewTarget(request);
    setReviewAction(action);
    setReviewNote('');
    setReviewError('');
  };

  const closeReview = () => {
    if (reviewing) return;
    setReviewTarget(null);
    setReviewAction('');
    setReviewNote('');
    setReviewError('');
  };

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!reviewTarget || reviewing) return;
    setReviewing(true);
    setReviewError('');
    try {
      await apiService.reviewTariffRequest(reviewTarget._id, {
        action: reviewAction,
        reviewNote: reviewNote.trim()
      });
      const name = fullNameOf(reviewTarget);
      setSuccess(
        reviewAction === 'approve'
          ? `${name} uchun Pro tarif tasdiqlandi. To'lov naqd pul orqali olinganligi qayd etildi.`
          : `${name} ning Pro tarif arizasi rad etildi.`
      );
      setReviewing(false);
      setReviewTarget(null);
      setReviewAction('');
      setReviewNote('');
      await loadRequests(true);
    } catch (err) {
      setReviewError(err?.response?.data?.message || "Arizani ko'rib chiqishda xatolik yuz berdi");
      setReviewing(false);
    }
  };

  const tabs = [
    { key: 'pending', label: 'Kutilayotgan', count: counts.pending },
    { key: 'all', label: 'Barchasi', count: counts.total },
    { key: 'approved', label: 'Tasdiqlangan', count: counts.approved },
    { key: 'rejected', label: 'Rad etilgan', count: counts.rejected }
  ];

  const reviewName = reviewTarget ? fullNameOf(reviewTarget) : '';
  const reviewPackage = getProPackage(reviewTarget?.packageMonths);

  return (
    <div className="tariff-admin-page">
      <header className="tariff-admin-head">
        <div>
          <p className="tariff-admin-eyebrow">Tariflar boshqaruvi</p>
          <h1 className="tariff-admin-title">Tarif arizalari</h1>
          <p className="tariff-admin-subtitle">
            O'qituvchilarning Pro tarif uchun arizalarini ko'rib chiqing. Pro tarif narxi — {PRO_PLAN_PRICE_LABEL}{' '}
            {PRO_PLAN_PERIOD_LABEL}, to'lov faqat naqd pul orqali qabul qilinadi — tasdiqlagach foydalanuvchida Pro
            tarif faollashadi.
          </p>
        </div>
        <button
          type="button"
          className="tariff-admin-refresh"
          onClick={() => loadRequests()}
          disabled={loading}
        >
          <TeacherUiIcon name="refresh" size={16} /> Yangilash
        </button>
      </header>

      {error && (
        <div className="tariff-admin-alert is-error">
          <TeacherUiIcon name="warning" size={16} /> {error}
        </div>
      )}
      {success && (
        <div className="tariff-admin-alert is-success">
          <TeacherUiIcon name="check" size={16} /> {success}
        </div>
      )}

      <div className="tariff-admin-stats">
        <div className="tariff-admin-stat is-pending">
          <span className="tariff-admin-stat-icon"><TeacherUiIcon name="clock" size={18} /></span>
          <div>
            <span>Kutilayotgan arizalar</span>
            <strong>{counts.pending}</strong>
          </div>
        </div>
        <div className="tariff-admin-stat is-approved">
          <span className="tariff-admin-stat-icon"><TeacherUiIcon name="check" size={18} /></span>
          <div>
            <span>Tasdiqlangan</span>
            <strong>{counts.approved}</strong>
          </div>
        </div>
        <div className="tariff-admin-stat is-rejected">
          <span className="tariff-admin-stat-icon"><TeacherUiIcon name="close" size={18} /></span>
          <div>
            <span>Rad etilgan</span>
            <strong>{counts.rejected}</strong>
          </div>
        </div>
        <div className="tariff-admin-stat is-cash">
          <span className="tariff-admin-stat-icon"><TeacherUiIcon name="salary" size={18} /></span>
          <div>
            <span>Pro tarif narxi</span>
            <strong className="is-text">
              {PRO_PLAN_PRICE_LABEL} {PRO_PLAN_PERIOD_LABEL}
            </strong>
          </div>
        </div>
      </div>

      <div className="tariff-admin-toolbar">
        <div className="tariff-admin-tabs" role="tablist" aria-label="Ariza holati">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={filter === tab.key}
              className={`tariff-admin-tab ${filter === tab.key ? 'is-active' : ''}`}
              onClick={() => setFilter(tab.key)}
            >
              {tab.label}
              <span className="tariff-admin-tab-count">{tab.count}</span>
            </button>
          ))}
        </div>
        <div className="tariff-admin-search">
          <span className="tariff-admin-search-icon"><TeacherUiIcon name="search" size={15} /></span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ism yoki telefon bo'yicha qidirish..."
            aria-label="Arizalarni qidirish"
          />
        </div>
      </div>

      {loading ? (
        <div className="tariff-admin-loading">
          <div className="tariff-admin-spinner" />
          <span>Arizalar yuklanmoqda...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="tariff-admin-empty">
          <span className="tariff-admin-empty-icon"><TeacherUiIcon name="assignment" size={26} /></span>
          <strong>
            {filter === 'pending'
              ? "Kutilayotgan arizalar yo'q"
              : search.trim()
                ? "Qidiruv bo'yicha ariza topilmadi"
                : "Bu bo'limda arizalar yo'q"}
          </strong>
          <span>
            {filter === 'pending'
              ? "O'qituvchilar Pro tarif uchun ariza qoldirganda shu yerda ko'rinadi."
              : "Boshqa holatni tanlab ko'ring."}
          </span>
        </div>
      ) : (
        <div className="tariff-admin-list">
          {filtered.map((req) => {
            const u = req.user || {};
            const name = fullNameOf(req);
            const status = STATUS_META[req.status] || STATUS_META.pending;
            const pkg = getProPackage(req.packageMonths);
            return (
              <article key={req._id} className={`tariff-admin-card is-${req.status}`}>
                <div className="tariff-admin-card-main">
                  <div className="tariff-admin-avatar">{initialsOf(req)}</div>
                  <div className="tariff-admin-user">
                    <div className="tariff-admin-user-name">
                      <strong>{name}</strong>
                      <span className={`tariff-admin-plan ${u.plan === 'pro' ? 'is-pro' : ''}`}>
                        {u.plan === 'pro' ? 'Pro' : 'Free'}
                      </span>
                    </div>
                    <div className="tariff-admin-meta">
                      <span><TeacherUiIcon name="profile" size={13} /> {ROLE_LABEL[u.role] || u.role || 'Foydalanuvchi'}</span>
                      <span><TeacherUiIcon name="phone" size={13} /> {req.phone || u.phone || '—'}</span>
                      <span><TeacherUiIcon name="clock" size={13} /> {formatDateTime(req.createdAt)}</span>
                    </div>
                    {req.note && <p className="tariff-admin-note">Izoh: {req.note}</p>}
                  </div>
                </div>

                <div className="tariff-admin-card-side">
                  <div className="tariff-admin-request-info">
                    <span className={`tariff-admin-status ${status.className}`}>{status.label}</span>
                    <span className="tariff-admin-requested">
                      <TeacherUiIcon name="sparkle" size={13} /> Pro tarif • {pkg.label} • {pkg.priceLabel}
                    </span>
                    <span className="tariff-admin-payment">
                      <TeacherUiIcon name="salary" size={13} /> Naqd pul
                    </span>
                  </div>

                  {req.status === 'pending' ? (
                    <div className="tariff-admin-actions">
                      <button
                        type="button"
                        className="tariff-admin-btn is-approve"
                        onClick={() => openReview(req, 'approve')}
                      >
                        <TeacherUiIcon name="check" size={15} /> Tasdiqlash
                      </button>
                      <button
                        type="button"
                        className="tariff-admin-btn is-reject"
                        onClick={() => openReview(req, 'reject')}
                      >
                        <TeacherUiIcon name="close" size={15} /> Rad etish
                      </button>
                    </div>
                  ) : (
                    <div className="tariff-admin-review-info">
                      {req.reviewedBy && (
                        <span>
                          Ko'rib chiqdi: {req.reviewedBy.firstName || ''} {req.reviewedBy.lastName || ''}
                        </span>
                      )}
                      {req.reviewedAt && <span>{formatDateTime(req.reviewedAt)}</span>}
                      {req.reviewNote && <span className="tariff-admin-review-note">Izoh: {req.reviewNote}</span>}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {reviewTarget && (
        <div className="tariff-admin-modal-overlay" role="presentation" onClick={closeReview}>
          <div
            className="tariff-admin-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tariff-review-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tariff-admin-modal-head">
              <div>
                <p className="tariff-admin-eyebrow">Pro tarif arizasi</p>
                <h2 id="tariff-review-title" className="tariff-admin-modal-title">
                  {reviewAction === 'approve' ? 'Arizani tasdiqlash' : 'Arizani rad etish'}
                </h2>
              </div>
              <button
                type="button"
                className="tariff-admin-modal-close"
                onClick={closeReview}
                disabled={reviewing}
                aria-label="Yopish"
              >
                <TeacherUiIcon name="close" size={18} />
              </button>
            </div>

            <p className="tariff-admin-modal-desc">
              {reviewAction === 'approve'
                ? `${reviewName} uchun Pro tarifni tasdiqlaysizmi? Paket — ${reviewPackage.label}, to'lov summasi — ${reviewPackage.priceLabel} (naqd pul). To'lov qabul qilinganligiga ishonch hosil qiling, tasdiqlagach Pro tarif ${reviewPackage.label} muddatga faollashadi.`
                : `${reviewName} ning Pro tarif arizasini rad etmoqchimisiz? Foydalanuvchi Free tarifda qolaveradi.`}
            </p>

            {reviewAction === 'approve' && (
              <div className="tariff-admin-cash-box">
                <span><TeacherUiIcon name="salary" size={18} /></span>
                <div>
                  <small>To'lov: naqd pul • {reviewPackage.label}</small>
                  <strong>{reviewPackage.priceLabel}</strong>
                </div>
              </div>
            )}

            <form className="tariff-admin-review-form" onSubmit={handleReviewSubmit}>
              <label className="tariff-admin-field">
                <span>{reviewAction === 'approve' ? 'Izoh (ixtiyoriy)' : 'Rad etish sababi (ixtiyoriy)'}</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder={
                    reviewAction === 'approve'
                      ? "Masalan: naqd to'lov qabul qilindi"
                      : "Masalan: to'lov amalga oshirilmagan"
                  }
                  disabled={reviewing}
                />
                <small className="tariff-admin-counter">{reviewNote.length}/500</small>
              </label>

              {reviewError && (
                <div className="tariff-admin-alert is-error">
                  <TeacherUiIcon name="warning" size={15} /> {reviewError}
                </div>
              )}

              <div className="tariff-admin-modal-actions">
                <button
                  type="button"
                  className="tariff-admin-btn is-secondary"
                  onClick={closeReview}
                  disabled={reviewing}
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className={`tariff-admin-btn ${reviewAction === 'approve' ? 'is-approve' : 'is-reject'}`}
                  disabled={reviewing}
                >
                  {reviewing
                    ? 'Saqlanmoqda...'
                    : reviewAction === 'approve'
                      ? 'Tasdiqlash'
                      : 'Rad etish'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TariffRequests;
