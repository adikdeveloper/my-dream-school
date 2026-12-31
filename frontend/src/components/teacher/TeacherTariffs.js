import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import apiService from '../../services/apiService';
import authService from '../../services/authService';
import { formatUzLongDate } from '../../utils/uzDate';
import { PRO_PLAN_PRICE_LABEL, PRO_PLAN_PERIOD_LABEL } from '../../utils/tariff';
import TeacherUiIcon from './TeacherUiIcon';
import './TeacherTariffs.css';

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    tagline: "Maktab jarayonlarini yuritish uchun asosiy vositalar",
    price: "0 so'm",
    period: '/ oy',
    icon: 'book',
    features: [
      'Sinf jurnali, davomat va baholar',
      'Dars rejalari va oylik hisobotlar',
      'Dars jadvali va almashtirishlar',
      "O'quvchilar ro'yxati va testlar",
      'Chat va bildirishnomalar'
    ]
  },
  {
    id: 'pro',
    name: 'Pro',
    recommended: true,
    tagline: "AI yordamida vaqtni tejang va sifatni oshiring",
    price: PRO_PLAN_PRICE_LABEL,
    period: PRO_PLAN_PERIOD_LABEL,
    icon: 'sparkle',
    features: [
      'AI yordamchi: suhbat va baholar tahlili',
      'AI orqali dars jadvalini yaratish',
      'AI orqali testlar yaratish',
      'AI orqali dars rejasini tayyorlash',
      "Hisobotlarni AI to'liq tayyorlab beradi",
      'Chat va profilda Pro belgisi',
      'Free tarifdagi barcha imkoniyatlar'
    ]
  }
];

const TeacherTariffs = () => {
  const { user, updateUser } = useAuth();
  const currentPlan = user?.plan === 'pro' ? 'pro' : 'free';

  const [switching, setSwitching] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [requests, setRequests] = useState([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState('');
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [requestForm, setRequestForm] = useState({ phone: '', note: '' });
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestError, setRequestError] = useState('');

  const pendingRequest = requests.find((r) => r.status === 'pending') || null;
  const latestRequest = requests[0] || null;

  const loadRequests = useCallback(async () => {
    try {
      setRequestsLoading(true);
      const data = await apiService.getMyTariffRequests();
      setRequests(Array.isArray(data?.requests) ? data.requests : []);
    } catch (err) {
      // Arizalar yuklanmasa ham tarif sahifasi ishlayveradi
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  // Direktor tasdiqlagan tarifni sahifaga kirganda darhol aks ettirish
  useEffect(() => {
    let active = true;
    authService.getCurrentUser()
      .then((fresh) => {
        if (!active || !fresh) return;
        const freshPlan = fresh.plan === 'pro' ? 'pro' : 'free';
        if (freshPlan !== currentPlan) {
          updateUser({ ...(user || {}), ...fresh, plan: freshPlan });
        }
      })
      .catch(() => {});
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!success) return undefined;
    const timer = setTimeout(() => setSuccess(''), 6000);
    return () => clearTimeout(timer);
  }, [success]);

  useEffect(() => {
    if (!error) return undefined;
    const timer = setTimeout(() => setError(''), 6000);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    if (!showRequestModal) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape' && !submittingRequest) setShowRequestModal(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [showRequestModal, submittingRequest]);

  const openProRequest = () => {
    if (currentPlan === 'pro' || pendingRequest || requestsLoading) return;
    setRequestForm({ phone: user?.phone || '', note: '' });
    setRequestError('');
    setShowRequestModal(true);
  };

  const handleRequestSubmit = async (e) => {
    e.preventDefault();
    if (submittingRequest) return;
    const phone = requestForm.phone.trim();
    if (!phone) {
      setRequestError('Telefon raqamni kiriting');
      return;
    }

    setSubmittingRequest(true);
    setRequestError('');
    setError('');
    setSuccess('');
    try {
      const data = await apiService.createTariffRequest({ phone, note: requestForm.note.trim() });
      const created = data?.request;
      if (created) {
        setRequests((prev) => [created, ...prev.filter((r) => String(r._id) !== String(created._id))]);
      } else {
        loadRequests();
      }
      setShowRequestModal(false);
      setSuccess("Arizangiz yuborildi. Direktor naqd to'lovni tasdiqlagach Pro tarif faollashadi.");
    } catch (err) {
      const status = err?.response?.status;
      const message = err?.response?.data?.message || "Arizani yuborishda xatolik yuz berdi";
      if (status === 409) {
        setShowRequestModal(false);
        setError(message);
        loadRequests();
      } else {
        setRequestError(message);
      }
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleCancelRequest = async (id) => {
    if (!window.confirm("Pro tarif uchun arizani bekor qilmoqchimisiz?")) return;
    setCancellingId(id);
    setError('');
    setSuccess('');
    try {
      await apiService.cancelTariffRequest(id);
      setRequests((prev) => prev.filter((r) => String(r._id) !== String(id)));
      setSuccess('Ariza bekor qilindi.');
    } catch (err) {
      setError(err?.response?.data?.message || "Arizani bekor qilishda xatolik yuz berdi");
    } finally {
      setCancellingId('');
    }
  };

  const handleSwitchToFree = async () => {
    if (currentPlan !== 'pro' || switching) return;
    if (!window.confirm("Free tarifga qaytilsinmi? Pro imkoniyatlari o'chiriladi.")) return;

    setSwitching('free');
    setError('');
    setSuccess('');
    try {
      const data = await apiService.updateMyPlan('free');
      const nextPlan = data?.plan === 'pro' ? 'pro' : 'free';
      updateUser({ ...(user || {}), plan: nextPlan });
      setSuccess("Tarifingiz Free ga o'zgartirildi.");
    } catch (err) {
      setError(err?.response?.data?.message || "Tarifni o'zgartirishda xatolik yuz berdi");
    } finally {
      setSwitching('');
    }
  };

  return (
    <div className="tariffs-page">
      <header className="tariffs-head">
        <div>
          <p className="tariffs-eyebrow">Obuna va imkoniyatlar</p>
          <h1 className="tariffs-title">Tariflar</h1>
          <p className="tariffs-subtitle">
            Free bilan boshlang yoki Pro uchun ariza qoldiring. Pro tarif naqd to'lov direktor tomonidan tasdiqlangach faollashadi.
          </p>
        </div>
        <div className={`tariffs-current ${currentPlan === 'pro' ? 'is-pro' : 'is-free'}`}>
          <span className="tariffs-current-icon">
            <TeacherUiIcon name={currentPlan === 'pro' ? 'sparkle' : 'star'} size={18} />
          </span>
          <div>
            <span className="tariffs-current-label">Joriy tarifingiz</span>
            <strong className="tariffs-current-name">{currentPlan === 'pro' ? 'Pro' : 'Free'}</strong>
          </div>
        </div>
      </header>

      {error && (
        <div className="td-alert td-alert--error">
          <TeacherUiIcon name="warning" size={15} /> {error}
        </div>
      )}
      {success && (
        <div className="td-alert td-alert--success">
          <TeacherUiIcon name="check" size={15} /> {success}
        </div>
      )}

      {currentPlan !== 'pro' && pendingRequest && (
        <div className="tariff-request-banner is-pending">
          <span className="tariff-request-banner-icon">
            <TeacherUiIcon name="clock" size={18} />
          </span>
          <div className="tariff-request-banner-body">
            <strong>Pro tarif arizangiz ko'rib chiqilmoqda</strong>
            <span>
              {pendingRequest.createdAt
                ? `${formatUzLongDate(pendingRequest.createdAt, { year: true })} da yuborilgan`
                : 'Yuborilgan'}
              {' • '}To'lov: {PRO_PLAN_PRICE_LABEL} / oy, naqd pul. Direktor tasdiqlagach Pro tarif faollashadi.
            </span>
          </div>
          <button
            type="button"
            className="tariff-request-cancel"
            onClick={() => handleCancelRequest(pendingRequest._id)}
            disabled={cancellingId === pendingRequest._id}
          >
            {cancellingId === pendingRequest._id ? 'Bekor qilinmoqda...' : 'Arizani bekor qilish'}
          </button>
        </div>
      )}

      {currentPlan !== 'pro' && !pendingRequest && latestRequest?.status === 'rejected' && (
        <div className="tariff-request-banner is-rejected">
          <span className="tariff-request-banner-icon">
            <TeacherUiIcon name="warning" size={18} />
          </span>
          <div className="tariff-request-banner-body">
            <strong>Oldingi Pro arizangiz rad etilgan</strong>
            <span>
              {latestRequest.reviewNote ? `Sabab: ${latestRequest.reviewNote}. ` : ''}
              Qayta ariza qoldirishingiz mumkin. To'lov faqat naqd pul orqali amalga oshiriladi.
            </span>
          </div>
        </div>
      )}

      <div className="tariffs-grid">
        {PLANS.map((plan) => {
          const isCurrent = plan.id === currentPlan;
          const isPro = plan.id === 'pro';
          const proPending = isPro && Boolean(pendingRequest);
          const isBusy = isPro
            ? (requestsLoading && currentPlan !== 'pro') || submittingRequest || proPending
            : switching === 'free';
          const buttonDisabled = isCurrent || isBusy || (isPro ? Boolean(switching) : false);

          let buttonContent;
          if (isCurrent) {
            buttonContent = (
              <>
                <TeacherUiIcon name="check" size={15} /> Joriy tarif
              </>
            );
          } else if (isPro) {
            if (proPending) {
              buttonContent = (
                <>
                  <TeacherUiIcon name="clock" size={15} /> Ariza ko'rib chiqilmoqda
                </>
              );
            } else if (requestsLoading) {
              buttonContent = 'Tekshirilmoqda...';
            } else {
              buttonContent = (
                <>
                  <TeacherUiIcon name="assignment" size={15} /> Ariza qoldirish
                </>
              );
            }
          } else if (switching === 'free') {
            buttonContent = "O'tilmoqda...";
          } else {
            buttonContent = 'Free tarifga qaytish';
          }

          return (
            <section
              key={plan.id}
              className={`tariff-card ${isPro ? 'tariff-card-pro' : 'tariff-card-free'} ${isCurrent ? 'is-current' : ''}`}
            >
              {isPro && <span className="tariff-ribbon">Tavsiya etiladi</span>}
              <div className="tariff-card-head">
                <span className={`tariff-card-icon ${isPro ? 'is-pro' : 'is-free'}`}>
                  <TeacherUiIcon name={plan.icon} size={20} />
                </span>
                <div>
                  <h2 className="tariff-name">{plan.name}</h2>
                  <p className="tariff-tagline">{plan.tagline}</p>
                </div>
              </div>

              <div className="tariff-price-row">
                <span className="tariff-price">{plan.price}</span>
                <span className="tariff-period">{plan.period}</span>
              </div>

              <ul className="tariff-features">
                {plan.features.map((feature) => (
                  <li key={feature}>
                    <span className={`tariff-feature-check ${isPro ? 'is-pro' : 'is-free'}`}>
                      <TeacherUiIcon name="check" size={12} />
                    </span>
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>

              {isPro && (
                <div className="tariff-cash-note">
                  <TeacherUiIcon name="salary" size={15} />
                  <span>
                    To'lov faqat naqd pul orqali — {PRO_PLAN_PRICE_LABEL} / oy. Arizani direktor tasdiqlaydi
                  </span>
                </div>
              )}

              <button
                type="button"
                className={`tariff-btn ${isCurrent ? 'is-current' : isPro ? 'is-pro' : 'is-free'}`}
                disabled={buttonDisabled}
                onClick={isPro ? openProRequest : handleSwitchToFree}
              >
                {buttonContent}
              </button>
            </section>
          );
        })}
      </div>

      <div className="tariffs-note">
        <span className="tariffs-note-icon"><TeacherUiIcon name="info" size={17} /></span>
        <span>
          Pro tarif — {PRO_PLAN_PRICE_LABEL} / oy. To'lov faqat naqd pul orqali qabul qilinadi. Pro tarif uchun
          ariza qoldirasiz, u direktor dashboardida tasdiqlangach profilingizda Pro tarif saqlanadi. Onlayn to'lov
          tizimi mavjud emas.
        </span>
      </div>

      {showRequestModal && (
        <div
          className="tariff-modal-overlay"
          role="presentation"
          onClick={() => { if (!submittingRequest) setShowRequestModal(false); }}
        >
          <div
            className="tariff-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tariff-request-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tariff-modal-head">
              <div>
                <p className="tariffs-eyebrow">Pro tarif</p>
                <h2 id="tariff-request-title" className="tariff-modal-title">Ariza qoldirish</h2>
              </div>
              <button
                type="button"
                className="tariff-modal-close"
                onClick={() => setShowRequestModal(false)}
                disabled={submittingRequest}
                aria-label="Yopish"
              >
                <TeacherUiIcon name="close" size={18} />
              </button>
            </div>

            <p className="tariff-modal-desc">
              Ariza direktor paneliga yuboriladi. Pro tarif narxi — {PRO_PLAN_PRICE_LABEL} / oy. To'lov faqat naqd
              pul orqali qabul qilinadi va direktor tasdiqlagach profilingizda Pro tarif faollashadi.
            </p>

            <div className="tariff-payment-box">
              <span className="tariff-payment-icon">
                <TeacherUiIcon name="salary" size={19} />
              </span>
              <div className="tariff-payment-info">
                <span>Pro tarif narxi</span>
                <strong>
                  {PRO_PLAN_PRICE_LABEL} <small>{PRO_PLAN_PERIOD_LABEL}</small>
                </strong>
              </div>
              <span className="tariff-payment-tag">Naqd pul</span>
            </div>

            <form className="tariff-request-form" onSubmit={handleRequestSubmit}>
              <label className="tariff-field">
                <span>Telefon raqam</span>
                <input
                  type="tel"
                  value={requestForm.phone}
                  onChange={(e) => setRequestForm((prev) => ({ ...prev, phone: e.target.value }))}
                  placeholder="+998 90 123 45 67"
                  required
                  disabled={submittingRequest}
                />
              </label>
              <label className="tariff-field">
                <span>Izoh (ixtiyoriy)</span>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={requestForm.note}
                  onChange={(e) => setRequestForm((prev) => ({ ...prev, note: e.target.value }))}
                  placeholder="Masalan: to'lovni bugun amalga oshiraman"
                  disabled={submittingRequest}
                />
                <small>{requestForm.note.length}/500</small>
              </label>

              {requestError && (
                <div className="tariff-form-error">
                  <TeacherUiIcon name="warning" size={14} /> {requestError}
                </div>
              )}

              <div className="tariff-modal-actions">
                <button
                  type="button"
                  className="tariff-btn tariff-btn-ghost"
                  onClick={() => setShowRequestModal(false)}
                  disabled={submittingRequest}
                >
                  Bekor qilish
                </button>
                <button type="submit" className="tariff-btn is-pro" disabled={submittingRequest}>
                  {submittingRequest ? (
                    'Yuborilmoqda...'
                  ) : (
                    <>
                      <TeacherUiIcon name="send" size={15} /> Arizani yuborish
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeacherTariffs;
