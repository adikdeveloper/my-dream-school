import React, { useEffect } from 'react';
import ProGate from './ProGate';
import TeacherUiIcon from './TeacherUiIcon';
import './ProModal.css';

// Pro imkoniyatga oid tugma bosilganda Free foydalanuvchiga ko'rsatiladigan modal
const ProModal = ({ onClose, title, description, features = [] }) => {
  useEffect(() => {
    const handleKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="pro-modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="pro-modal-dialog"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="pro-modal-close"
          onClick={onClose}
          aria-label="Yopish"
        >
          <TeacherUiIcon name="close" size={18} />
        </button>
        <ProGate title={title} description={description} features={features} />
      </div>
    </div>
  );
};

export default ProModal;
