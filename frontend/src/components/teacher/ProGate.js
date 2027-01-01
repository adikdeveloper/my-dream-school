import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PRO_PLAN_PRICE_LABEL, PRO_PLAN_PERIOD_LABEL } from '../../utils/tariff';
import TeacherUiIcon from './TeacherUiIcon';
import './ProGate.css';

// Pro tarifga o'tish uchun umumiy blok (Free foydalanuvchilar uchun)
const ProGate = ({ title, description, features = [] }) => {
  const { user } = useAuth();
  const isPendingPro = user?.plan !== 'pro';

  return (
    <section className="pro-gate">
      <span className="pro-gate-icon">
        <TeacherUiIcon name="lock" size={26} />
      </span>
      <span className="pro-gate-badge">
        <TeacherUiIcon name="sparkle" size={12} /> Pro imkoniyat
      </span>
      <h2 className="pro-gate-title">{title || "Bu bo'lim Pro tarif uchun"}</h2>
      <p className="pro-gate-desc">
        {description || "Bu imkoniyatdan foydalanish uchun Pro tarifga o'ting. To'lov faqat naqd pul orqali, direktor tasdig'idan keyin faollashadi."}
      </p>

      {features.length > 0 && (
        <ul className="pro-gate-features">
          {features.map((feature) => (
            <li key={feature}>
              <span className="pro-gate-check"><TeacherUiIcon name="check" size={12} /></span>
              <span>{feature}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="pro-gate-footer">
        <span className="pro-gate-price">
          <strong>{PRO_PLAN_PRICE_LABEL}</strong> {PRO_PLAN_PERIOD_LABEL} • naqd pul
        </span>
        {isPendingPro && (
          <Link to="/teacher/tariffs" className="pro-gate-btn">
            <TeacherUiIcon name="star" size={15} /> Pro uchun ariza qoldirish
          </Link>
        )}
      </div>
    </section>
  );
};

export default ProGate;
