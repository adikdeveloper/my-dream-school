import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import apiService from '../../services/apiService';
import { formatUzShortDate } from '../../utils/uzDate';
import ProGate from './ProGate';
import TeacherUiIcon from './TeacherUiIcon';
import './TeacherMaterials.css';

const FILE_BASE = process.env.REACT_APP_API_URL?.replace('/api', '') || 'https://my-dream-school.onrender.com';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_FILE_MB = 10;
const ACCEPT_ATTR = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.epub,.mobi,.rtf,.odt,.ods,.odp,.zip,.rar,.7z,.jpg,.jpeg,.png,.gif,.webp,.mp4,.webm,.mov,.avi,.mkv,.mp3,.wav,.ogg,.m4a';
const ALLOWED_EXT = /\.(pdf|doc|docx|ppt|pptx|xls|xlsx|txt|epub|mobi|rtf|odt|ods|odp|zip|rar|7z|jpg|jpeg|png|gif|webp|mp4|webm|mov|avi|mkv|mp3|wav|ogg|m4a)$/i;

const CATEGORY_META = {
  book: { label: 'Kitob / hujjat', short: 'Hujjat', icon: 'book' },
  video: { label: 'Video / audio', short: 'Media', icon: 'camera' },
  file: { label: 'Boshqa fayl', short: 'Fayl', icon: 'attach' }
};

const FILTER_TABS = [
  { key: 'all', label: 'Barchasi' },
  { key: 'book', label: 'Kitob va hujjatlar' },
  { key: 'video', label: 'Video va audio' },
  { key: 'file', label: 'Boshqa fayllar' }
];

const formatSize = (bytes) => {
  const size = Number(bytes) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(size >= 10 * 1024 * 1024 ? 1 : 2)} MB`;
};

const fileExtension = (name) => {
  const match = /\.([a-zA-Z0-9]+)$/.exec(String(name || ''));
  return match ? match[1].toUpperCase() : '';
};

const iconForMaterial = (material) => {
  const ext = String(fileExtension(material?.originalName) || '').toLowerCase();
  if (material?.category === 'video') return 'camera';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return 'image';
  if (material?.category === 'book') return 'book';
  return 'attach';
};

const absoluteUrl = (url) => {
  if (!url) return '#';
  if (/^https?:\/\//i.test(url)) return url;
  return `${FILE_BASE}${url}`;
};

const TeacherMaterials = () => {
  const { user } = useAuth();
  const isPro = user?.plan === 'pro';

  const [materials, setMaterials] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [category, setCategory] = useState('all');
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const [deletingId, setDeletingId] = useState('');

  const [showUpload, setShowUpload] = useState(false);
  const [uploadForm, setUploadForm] = useState({ title: '', description: '', category: 'file', classId: '' });
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef(null);

  const loadMaterials = useCallback(async () => {
    if (!isPro) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiService.getMaterials();
      setMaterials(Array.isArray(data?.materials) ? data.materials : []);
    } catch (err) {
      setError(err?.response?.data?.message || "Materiallarni yuklashda xatolik yuz berdi");
      setMaterials([]);
    } finally {
      setLoading(false);
    }
  }, [isPro]);

  const loadClasses = useCallback(async () => {
    if (!isPro) return;
    try {
      const data = await apiService.getTeacherMyClasses();
      setClasses(Array.isArray(data) ? data : []);
    } catch (err) {
      setClasses([]);
    }
  }, [isPro]);

  useEffect(() => {
    loadMaterials();
    loadClasses();
  }, [loadMaterials, loadClasses]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!showUpload) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape' && !uploading) setShowUpload(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [showUpload, uploading]);

  const counts = useMemo(() => {
    const base = { all: materials.length, book: 0, video: 0, file: 0 };
    materials.forEach((item) => {
      if (base[item.category] !== undefined) base[item.category] += 1;
    });
    return base;
  }, [materials]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return materials.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (classFilter && String(item.class?._id || item.class || '') !== classFilter) return false;
      if (query) {
        const haystack = [
          item.title,
          item.description,
          item.originalName,
          item.subject?.name,
          item.class?.name
        ].filter(Boolean).join(' ').toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [materials, category, classFilter, search]);

  const openUpload = () => {
    setUploadForm({ title: '', description: '', category: 'file', classId: classFilter || '' });
    setSelectedFile(null);
    setFileError('');
    setUploadError('');
    setUploadProgress(0);
    setShowUpload(true);
  };

  const validateAndSetFile = (file) => {
    setFileError('');
    setUploadError('');
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!ALLOWED_EXT.test(file.name || '')) {
      setSelectedFile(null);
      setFileError("Bu fayl turi qo'llab-quvvatlanmaydi. PDF, Word, Excel, PowerPoint, EPUB, rasm, audio yoki video yuklang.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setSelectedFile(null);
      setFileError(`Fayl hajmi ${MAX_FILE_MB} MB dan oshmasligi kerak. Tanlangan fayl: ${formatSize(file.size)}`);
      return;
    }
    setSelectedFile(file);
    setUploadForm((prev) => ({
      ...prev,
      title: prev.title.trim() ? prev.title : String(file.name || '').replace(/\.[^.]+$/, '').slice(0, 200),
      category: prev.category === 'file' ? (() => {
        const ext = String(fileExtension(file.name)).toLowerCase();
        if (['mp4', 'webm', 'mov', 'avi', 'mkv', 'mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return 'video';
        if (['pdf', 'epub', 'mobi', 'doc', 'docx', 'txt', 'rtf', 'odt'].includes(ext)) return 'book';
        return 'file';
      })() : prev.category
    }));
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) validateAndSetFile(file);
  };

  const handleUploadSubmit = async (event) => {
    event.preventDefault();
    if (uploading) return;
    if (!selectedFile) {
      setFileError('Yuklash uchun fayl tanlang');
      return;
    }
    const title = uploadForm.title.trim();
    if (!title) {
      setUploadError('Material nomini kiriting');
      return;
    }

    setUploading(true);
    setUploadError('');
    setUploadProgress(0);
    try {
      const formData = new FormData();
      formData.append('title', title);
      formData.append('description', uploadForm.description.trim());
      formData.append('category', uploadForm.category);
      if (uploadForm.classId) formData.append('classId', uploadForm.classId);
      formData.append('file', selectedFile);

      const data = await apiService.uploadMaterial(formData, (event) => {
        if (event?.total) {
          setUploadProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
        }
      });
      setUploadProgress(100);
      if (data?.material) {
        setMaterials((prev) => [data.material, ...prev]);
      } else {
        loadMaterials();
      }
      setShowUpload(false);
      setNotice({ type: 'success', message: data?.message || 'Material muvaffaqiyatli yuklandi' });
    } catch (err) {
      setUploadError(err?.response?.data?.message || "Material yuklashda xatolik yuz berdi");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (material) => {
    if (deletingId) return;
    if (!window.confirm(`«${material.title}» materialini o'chirmoqchimisiz?`)) return;
    setDeletingId(String(material._id));
    setError('');
    try {
      await apiService.deleteMaterial(material._id);
      setMaterials((prev) => prev.filter((item) => String(item._id) !== String(material._id)));
      setNotice({ type: 'success', message: "Material o'chirildi" });
    } catch (err) {
      setError(err?.response?.data?.message || "Materialni o'chirishda xatolik yuz berdi");
    } finally {
      setDeletingId('');
    }
  };

  if (!isPro) {
    return (
      <div className="tm-page">
        <header className="tm-head">
          <div>
            <p className="tm-eyebrow"><TeacherUiIcon name="sparkle" size={12} /> Pro imkoniyat</p>
            <h1 className="tm-title">Materiallar</h1>
            <p className="tm-subtitle">
              Elektron kitoblar, video darslar va o'quv fayllarini yagona joyda saqlang va o'quvchilar bilan ulashing.
            </p>
          </div>
        </header>
        <ProGate
          title="10 MB gacha materiallar — Pro tarifda"
          description="Pro tarifda elektron kitob, video, taqdimot va boshqa o'quv fayllarini 10 MB gacha yuklab, sinflaringizga biriktirishingiz mumkin."
          features={[
            '10 MB gacha fayl yuklash (PDF, Word, Excel, PowerPoint, EPUB)',
            'Video va audio darslar, rasmlar hamda arxivlar',
            "Materiallarni sinflar bo'yicha ajratish va qidirish",
            "O'quvchilar o'z sinflari materiallarini ko'ra oladi",
            'Barcha Pro imkoniyatlari: chuqur analitika, AI dars rejasi, avtomatlashtirish'
          ]}
        />
      </div>
    );
  }

  return (
    <div className="tm-page">
      <header className="tm-head">
        <div>
          <p className="tm-eyebrow"><TeacherUiIcon name="sparkle" size={12} /> Pro imkoniyat</p>
          <h1 className="tm-title">Materiallar</h1>
          <p className="tm-subtitle">
            Elektron kitob, video va o'quv fayllarini {MAX_FILE_MB} MB gacha yuklang. Har bir materialni sinfga biriktirib, o'quvchilarga taqdim eting.
          </p>
        </div>
        <button type="button" className="tm-upload-btn" onClick={openUpload}>
          <TeacherUiIcon name="plus" size={17} /> Material yuklash
        </button>
      </header>

      {error && (
        <div className="tm-alert">
          <TeacherUiIcon name="warning" size={16} /> {error}
        </div>
      )}
      {notice && (
        <div className={`tm-alert is-${notice.type}`}>
          <TeacherUiIcon name={notice.type === 'success' ? 'check' : 'warning'} size={16} /> {notice.message}
        </div>
      )}

      <div className="tm-toolbar">
        <div className="tm-tabs" role="tablist">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={category === tab.key}
              className={`tm-tab ${category === tab.key ? 'is-active' : ''}`}
              onClick={() => setCategory(tab.key)}
            >
              {tab.label}
              <span className="tm-tab-count">{counts[tab.key] || 0}</span>
            </button>
          ))}
        </div>
        <div className="tm-toolbar-right">
          {classes.length > 0 && (
            <select
              className="tm-select"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              aria-label="Sinf bo'yicha filtrlash"
            >
              <option value="">Barcha sinflar</option>
              {classes.map((cls) => (
                <option key={cls._id} value={cls._id}>{cls.name}</option>
              ))}
            </select>
          )}
          <div className="tm-search">
            <TeacherUiIcon name="search" size={15} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Material qidirish..."
              aria-label="Material qidirish"
            />
          </div>
          <button type="button" className="tm-refresh" onClick={loadMaterials} disabled={loading} title="Yangilash">
            <TeacherUiIcon name="refresh" size={15} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="tm-loading"><span className="tm-spinner" /> Materiallar yuklanmoqda...</div>
      ) : filtered.length === 0 ? (
        <div className="tm-empty">
          <span className="tm-empty-icon"><TeacherUiIcon name="book" size={28} /></span>
          <h2>{materials.length === 0 ? "Hozircha materiallar yo'q" : 'Mos material topilmadi'}</h2>
          <p>
            {materials.length === 0
              ? "Birinchi elektron kitob, video yoki hujjatni yuklab boshlang."
              : "Filtrlarni o'zgartirib yoki qidiruvni tozalab qayta ko'ring."}
          </p>
          {materials.length === 0 && (
            <button type="button" className="tm-upload-btn" onClick={openUpload}>
              <TeacherUiIcon name="plus" size={16} /> Material yuklash
            </button>
          )}
        </div>
      ) : (
        <div className="tm-grid">
          {filtered.map((material) => {
            const meta = CATEGORY_META[material.category] || CATEGORY_META.file;
            const ext = fileExtension(material.originalName);
            return (
              <article key={material._id} className={`tm-card is-${material.category || 'file'}`}>
                <div className="tm-card-top">
                  <span className={`tm-card-icon is-${material.category || 'file'}`}>
                    <TeacherUiIcon name={iconForMaterial(material)} size={22} />
                  </span>
                  <div className="tm-card-info">
                    <h3 title={material.title}>{material.title}</h3>
                    <span className="tm-card-file" title={material.originalName}>
                      {material.originalName}
                      {ext ? ` • ${ext}` : ''}
                    </span>
                  </div>
                </div>

                {material.description && (
                  <p className="tm-card-desc">{material.description}</p>
                )}

                <div className="tm-card-tags">
                  <span className={`tm-tag is-${material.category || 'file'}`}>{meta.label}</span>
                  {material.class?.name && (
                    <span className="tm-tag"><TeacherUiIcon name="users" size={11} /> {material.class.name}</span>
                  )}
                  {material.subject?.name && (
                    <span className="tm-tag"><TeacherUiIcon name="book" size={11} /> {material.subject.name}</span>
                  )}
                  <span className="tm-tag is-muted">{formatSize(material.size)}</span>
                </div>

                <div className="tm-card-footer">
                  <span className="tm-card-date">
                    <TeacherUiIcon name="calendar" size={12} /> {formatUzShortDate(material.createdAt)}
                  </span>
                  <div className="tm-card-actions">
                    <a
                      href={absoluteUrl(material.fileUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tm-action is-primary"
                    >
                      <TeacherUiIcon name="download" size={14} /> Ochish
                    </a>
                    <button
                      type="button"
                      className="tm-action is-danger"
                      onClick={() => handleDelete(material)}
                      disabled={deletingId === String(material._id)}
                      aria-label="O'chirish"
                      title="O'chirish"
                    >
                      <TeacherUiIcon name="trash" size={14} />
                      {deletingId === String(material._id) ? '...' : ''}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {showUpload && (
        <div
          className="tm-modal-overlay"
          role="presentation"
          onClick={() => { if (!uploading) setShowUpload(false); }}
        >
          <div
            className="tm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tm-upload-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tm-modal-head">
              <div>
                <p className="tm-eyebrow">Pro imkoniyat</p>
                <h2 id="tm-upload-title" className="tm-modal-title">Material yuklash</h2>
              </div>
              <button
                type="button"
                className="tm-modal-close"
                onClick={() => setShowUpload(false)}
                disabled={uploading}
                aria-label="Yopish"
              >
                <TeacherUiIcon name="close" size={18} />
              </button>
            </div>

            <form className="tm-form" onSubmit={handleUploadSubmit}>
              <div
                className={`tm-dropzone ${dragging ? 'is-dragging' : ''} ${selectedFile ? 'has-file' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPT_ATTR}
                  className="tm-file-input"
                  onChange={(e) => validateAndSetFile(e.target.files?.[0] || null)}
                  disabled={uploading}
                />
                {selectedFile ? (
                  <>
                    <span className="tm-dropzone-icon is-selected"><TeacherUiIcon name="check" size={22} /></span>
                    <strong>{selectedFile.name}</strong>
                    <span>{formatSize(selectedFile.size)} • almashtirish uchun bosing</span>
                  </>
                ) : (
                  <>
                    <span className="tm-dropzone-icon"><TeacherUiIcon name="attach" size={24} /></span>
                    <strong>Faylni bu yerga tashlang yoki tanlash uchun bosing</strong>
                    <span>PDF, Word, Excel, PowerPoint, EPUB, rasm, audio, video • {MAX_FILE_MB} MB gacha</span>
                  </>
                )}
              </div>
              {fileError && (
                <div className="tm-form-error">
                  <TeacherUiIcon name="warning" size={14} /> {fileError}
                </div>
              )}

              <div className="tm-grid-2">
                <label className="tm-field">
                  <span>Material nomi *</span>
                  <input
                    type="text"
                    value={uploadForm.title}
                    onChange={(e) => setUploadForm((prev) => ({ ...prev, title: e.target.value }))}
                    maxLength={200}
                    placeholder="Masalan: Algebra 7-sinf elektron kitobi"
                    required
                    disabled={uploading}
                  />
                </label>
                <label className="tm-field">
                  <span>Turi</span>
                  <select
                    value={uploadForm.category}
                    onChange={(e) => setUploadForm((prev) => ({ ...prev, category: e.target.value }))}
                    disabled={uploading}
                  >
                    <option value="book">Kitob / hujjat</option>
                    <option value="video">Video / audio</option>
                    <option value="file">Boshqa fayl</option>
                  </select>
                </label>
              </div>

              {classes.length > 0 && (
                <label className="tm-field">
                  <span>Sinf (ixtiyoriy)</span>
                  <select
                    value={uploadForm.classId}
                    onChange={(e) => setUploadForm((prev) => ({ ...prev, classId: e.target.value }))}
                    disabled={uploading}
                  >
                    <option value="">Barcha sinflar uchun</option>
                    {classes.map((cls) => (
                      <option key={cls._id} value={cls._id}>{cls.name}</option>
                    ))}
                  </select>
                </label>
              )}

              <label className="tm-field">
                <span>Tavsif (ixtiyoriy)</span>
                <textarea
                  rows={3}
                  value={uploadForm.description}
                  onChange={(e) => setUploadForm((prev) => ({ ...prev, description: e.target.value }))}
                  maxLength={1000}
                  placeholder="Material haqida qisqacha ma'lumot..."
                  disabled={uploading}
                />
              </label>

              {uploading && (
                <div className="tm-progress">
                  <div className="tm-progress-track">
                    <span style={{ width: `${uploadProgress}%` }} />
                  </div>
                  <span>{uploadProgress}%</span>
                </div>
              )}

              {uploadError && (
                <div className="tm-form-error">
                  <TeacherUiIcon name="warning" size={14} /> {uploadError}
                </div>
              )}

              <div className="tm-modal-actions">
                <button
                  type="button"
                  className="tm-btn is-ghost"
                  onClick={() => setShowUpload(false)}
                  disabled={uploading}
                >
                  Bekor qilish
                </button>
                <button type="submit" className="tm-btn is-primary" disabled={uploading}>
                  <TeacherUiIcon name="attach" size={15} />
                  {uploading ? 'Yuklanmoqda...' : 'Yuklash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeacherMaterials;
