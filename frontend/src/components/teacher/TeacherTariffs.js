import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import apiService from '../../services/apiService';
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
    price: 'Kelishilgan narx',
    period: 'maktab uchun',
    icon: 'sparkle',
    features: [
      'AI yordamchi: suhbat va baholar tahlili',
      'AI orqali dars jadvalini yaratish',
      'AI orqali testlar yaratish',
      'AI orqali dars rejasini tayyorlash',
      'Hisobotlarni AI to\'liq tayyorlab beradi',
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

  const handleSelectPlan = async (planId) => {
    if (planId === currentPlan || switching) return;
    const label = planId === 'pro' ? 'Pro' : 'Free';
    const confirmed = window.confirm(
      planId === 'pro'
        ? "Pro tarifga o'tilsinmi? Tanlangan tarif profilingizda saqlanadi."
        : "Free tarifga qaytilsinmi? Tanlangan tarif profilingizda saqlanadi."
    );
    if (!confirmed) return;

    setSwitching(planId);
    setError('');
    setSuccess('');
    try {
      const data = await apiService.updateMyPlan(planId);
      const nextPlan = data?.plan === 'pro' ? 'pro' : 'free';
      updateUser({ ...(user || {}), plan: nextPlan });
      setSuccess(`Tarifingiz ${nextPlan === 'pro' ? 'Pro' : 'Free'} ga o'zgartirildi va profilingizda saqlandi.`);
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
            O'zingizga mos tarifni tanlang — Free bilan boshlang yoki Pro'ning barcha AI imkoniyatlaridan foydalaning.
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

      <div className="tariffs-grid">
        {PLANS.map((plan) => {
          const isCurrent = plan.id === currentPlan;
          const isPro = plan.id === 'pro';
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

              <button
                type="button"
                className={`tariff-btn ${isCurrent ? 'is-current' : isPro ? 'is-pro' : 'is-free'}`}
                disabled={isCurrent || Boolean(switching)}
                onClick={() => handleSelectPlan(plan.id)}
              >
                {isCurrent ? (
                  <>
                    <TeacherUiIcon name="check" size={15} /> Joriy tarif
                  </>
                ) : switching === plan.id ? (
                  'Saqlanmoqda...'
                ) : isPro ? (
                  <>
                    <TeacherUiIcon name="sparkle" size={15} /> Pro tarifga o'tish
                  </>
                ) : (
                  "Free tarifga qaytish"
                )}
              </button>
            </section>
          );
        })}
      </div>

      <div className="tariffs-note">
        <span className="tariffs-note-icon"><TeacherUiIcon name="info" size={17} /></span>
        <span>
          Hozircha to'lov tizimi ulanmagan — tarifni almashtirib sinab ko'rishingiz mumkin, tanlangan tarif profilingizda saqlanadi.
          Pro tarifdagi AI imkoniyatlari bosqichma-bosqich to'liq yoqiladi.
        </span>
      </div>
    </div>
  );
};

export default TeacherTariffs;
