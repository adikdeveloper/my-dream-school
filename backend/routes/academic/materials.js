const express = require('express');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const TeacherMaterial = require('../../models/academic/TeacherMaterial');
const Class = require('../../models/academic/Class');
const Subject = require('../../models/academic/Subject');
const { materialUpload, materialsDir, MATERIAL_MAX_BYTES } = require('../../middleware/upload');
const { auth, authorize } = require('../../middleware/auth');
const { requirePro } = require('../../middleware/pro');

const router = express.Router();

const isValidId = (value) => typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const pickCategory = (requested, mimetype, originalName) => {
  if (['book', 'video', 'file'].includes(requested)) return requested;
  const mime = String(mimetype || '').toLowerCase();
  const ext = path.extname(String(originalName || '')).toLowerCase();
  if (mime.startsWith('video/') || ['.mp4', '.webm', '.mov', '.avi', '.mkv'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['.mp3', '.wav', '.ogg', '.m4a'].includes(ext)) return 'video';
  if (
    mime === 'application/pdf' ||
    mime.startsWith('text/') ||
    ['.pdf', '.epub', '.mobi', '.doc', '.docx', '.txt', '.rtf', '.odt'].includes(ext)
  ) {
    return 'book';
  }
  return 'file';
};

const removeStoredFile = (storedName) => {
  if (!storedName) return;
  const safeName = path.basename(storedName);
  const target = path.join(materialsDir, safeName);
  fs.unlink(target, () => {});
};

// Multer/busboy fayl nomini latin1 sifatida o'qiydi — UTF-8 nomlarni tiklaymiz
const decodeOriginalName = (name) => {
  const raw = String(name || '');
  if (!raw || /[^\u0000-\u00ff]/.test(raw)) return raw;
  try {
    const decoded = Buffer.from(raw, 'latin1').toString('utf8');
    return decoded.includes('\ufffd') ? raw : decoded;
  } catch (error) {
    return raw;
  }
};

// Multer xatolarini toza JSON ko'rinishida qaytaramiz
const acceptMaterialFile = (req, res, next) => {
  materialUpload.single('file')(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ message: "Fayl hajmi 10 MB dan oshmasligi kerak" });
      }
      return res.status(400).json({ message: err.message || 'Fayl yuklashda xatolik' });
    }
    if (req.file && req.file.size > MATERIAL_MAX_BYTES) {
      removeStoredFile(req.file.filename);
      return res.status(400).json({ message: "Fayl hajmi 10 MB dan oshmasligi kerak" });
    }
    return next();
  });
};

// GET /api/materials — o'qituvchi o'z materiallari (o'quvchi o'z sinfi materiallari)
router.get('/', auth, async (req, res) => {
  try {
    const { category, classId, search } = req.query;
    const filter = {};

    if (req.user.role === 'teacher' || req.user.role === 'admin') {
      if (req.user.role === 'teacher') filter.teacher = req.user._id;
    } else if (req.user.role === 'student') {
      const classes = await Class.find({ students: req.user._id, isActive: { $ne: false } }).select('_id').lean();
      const allowedClassIds = classes.map((item) => item._id);
      if (allowedClassIds.length === 0) return res.json({ materials: [], counts: { total: 0, book: 0, video: 0, file: 0 } });
      filter.class = { $in: allowedClassIds };
    } else {
      return res.json({ materials: [], counts: { total: 0, book: 0, video: 0, file: 0 } });
    }

    if (['book', 'video', 'file'].includes(category)) filter.category = category;
    const requestedClassId = isValidId(String(classId || '')) ? String(classId) : '';
    if (requestedClassId) {
      if (filter.class && filter.class.$in) {
        filter.class = { $in: filter.class.$in.filter((id) => String(id) === requestedClassId) };
      } else {
        filter.class = requestedClassId;
      }
    }
    if (search && String(search).trim()) {
      const rx = new RegExp(escapeRegex(String(search).trim().slice(0, 80)), 'i');
      filter.$or = [{ title: rx }, { description: rx }, { originalName: rx }];
    }

    const materials = await TeacherMaterial.find(filter)
      .populate('class', 'name grade section')
      .populate('subject', 'name')
      .populate('teacher', 'firstName lastName')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    const counts = { total: materials.length, book: 0, video: 0, file: 0 };
    for (const item of materials) {
      if (counts[item.category] !== undefined) counts[item.category] += 1;
    }

    res.json({ materials, counts });
  } catch (error) {
    console.error('Get materials error:', error);
    res.status(500).json({ message: "Materiallarni yuklashda xatolik yuz berdi" });
  }
});

// POST /api/materials — Pro o'qituvchi material yuklaydi (10 MB gacha)
router.post('/', auth, authorize('teacher'), requirePro, acceptMaterialFile, async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Yuklash uchun fayl tanlang' });
    }

    const originalName = decodeOriginalName(req.file.originalname || 'material');
    const title = String(req.body?.title || '').trim().slice(0, 200) || originalName.slice(0, 200);
    if (!title) {
      removeStoredFile(req.file.filename);
      return res.status(400).json({ message: 'Material nomini kiriting' });
    }

    let classId = null;
    if (req.body?.classId) {
      if (!isValidId(String(req.body.classId))) {
        removeStoredFile(req.file.filename);
        return res.status(400).json({ message: "Sinf tanlovi noto'g'ri" });
      }
      const allowedClass = await Class.findOne({
        _id: req.body.classId,
        isActive: { $ne: false },
        $or: [{ classTeacher: req.user._id }, { 'subjects.teacher': req.user._id }]
      }).select('_id').lean();
      if (!allowedClass) {
        removeStoredFile(req.file.filename);
        return res.status(403).json({ message: 'Bu sinf sizga biriktirilmagan' });
      }
      classId = allowedClass._id;
    }

    let subjectId = null;
    if (req.body?.subjectId) {
      if (!isValidId(String(req.body.subjectId))) {
        removeStoredFile(req.file.filename);
        return res.status(400).json({ message: "Fan tanlovi noto'g'ri" });
      }
      const subjectExists = await Subject.exists({ _id: req.body.subjectId });
      if (!subjectExists) {
        removeStoredFile(req.file.filename);
        return res.status(404).json({ message: 'Fan topilmadi' });
      }
      subjectId = req.body.subjectId;
    }

    const category = pickCategory(req.body?.category, req.file.mimetype, originalName);
    const description = String(req.body?.description || '').replace(/\u0000/g, '').trim().slice(0, 1000);

    const material = await TeacherMaterial.create({
      teacher: req.user._id,
      class: classId,
      subject: subjectId,
      title,
      description,
      category,
      originalName: originalName.slice(0, 260),
      storedName: req.file.filename,
      fileUrl: `/uploads/materials/${req.file.filename}`,
      mimeType: req.file.mimetype || 'application/octet-stream',
      size: req.file.size || 0
    });

    const populated = await TeacherMaterial.findById(material._id)
      .populate('class', 'name grade section')
      .populate('subject', 'name')
      .populate('teacher', 'firstName lastName')
      .lean();

    res.status(201).json({
      message: 'Material muvaffaqiyatli yuklandi',
      material: populated
    });
  } catch (error) {
    if (req.file?.filename) removeStoredFile(req.file.filename);
    console.error('Upload material error:', error);
    res.status(500).json({ message: "Material yuklashda xatolik yuz berdi" });
  }
});

// DELETE /api/materials/:id — faqat egasi o'chira oladi
router.delete('/:id', auth, authorize('teacher'), requirePro, async (req, res) => {
  try {
    if (!isValidId(String(req.params.id))) {
      return res.status(400).json({ message: "Material ID noto'g'ri" });
    }
    const material = await TeacherMaterial.findOneAndDelete({
      _id: req.params.id,
      teacher: req.user._id
    }).lean();
    if (!material) {
      return res.status(404).json({ message: 'Material topilmadi' });
    }
    removeStoredFile(material.storedName);
    res.json({ message: "Material o'chirildi" });
  } catch (error) {
    console.error('Delete material error:', error);
    res.status(500).json({ message: "Materialni o'chirishda xatolik yuz berdi" });
  }
});

module.exports = router;
