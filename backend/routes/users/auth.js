const express = require('express');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const User = require('../../models/users/User');
const Class = require('../../models/academic/Class');
const { auth } = require('../../middleware/auth');
const upload = require('../../middleware/upload');
const { buildProfileImageDataUrl } = require('../../middleware/upload');
const { verifyRecaptcha } = require('../../middleware/recaptcha');
const { ensureClassRoom, ensureGlobalGroup, STAFF_ROLES } = require('../../controllers/chat/chatHelpers');
const { hasPermission } = require('../../middleware/permissions');

const router = express.Router();

// Telefon raqam bandligi uchun yagona xabar (o'quvchi va o'qituvchi uchun bir xil).
const PHONE_EXISTS_MESSAGE = 'Bu telefon raqam allaqachon ro\'yxatdan o\'tgan';

const parseNonNegativeAmount = (value, fieldLabel) => {
  if (value === undefined || value === null || value === '') return null;

  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    const error = new Error(`${fieldLabel} musbat son bo'lishi kerak`);
    error.statusCode = 400;
    throw error;
  }

  return amount;
};

// Generate JWT Token
const generateToken = (userId) => {
  return jwt.sign(
    { userId },
    process.env.JWT_SECRET || 'your_super_secret_jwt_key_here',
    { expiresIn: process.env.JWT_EXPIRE || '7d' }
  );
};

// Optional auth: tokenli bo'lsa req.user'ni o'rnatadi, bo'lmasa o'tkazadi
const optionalAuth = async (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  if (!token) return next();
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your_super_secret_jwt_key_here');
    const user = await User.findById(decoded.userId).select('-password');
    if (user && user.isActive) req.user = user;
  } catch (e) { /* token noto'g'ri - anonim deb davom etamiz */ }
  next();
};

// @route   POST /api/auth/register
// @desc    Register a new user. Tekshiruv: birinchi user bo'lsa - har kim, boshqa holatda - ruxsat kerak
// @access  Mixed
router.post('/register', optionalAuth, upload.single('profileImage'), [
  body('phone').custom((value) => {
    // Remove all non-digits
    const cleaned = value.replace(/\D/g, '');
    // Check if it's a valid Uzbek number (9 digits or 998 + 9 digits)
    if (cleaned.length === 9 || (cleaned.length === 12 && cleaned.startsWith('998'))) {
      return true;
    }
    throw new Error('To\'g\'ri telefon raqam kiriting (9 yoki 12 raqam)');
  }),
  body('password').isLength({ min: 6 }).withMessage('Parol kamida 6 ta belgidan iborat bo\'lishi kerak'),
  body('firstName').notEmpty().trim().withMessage('Ism kiritilishi shart'),
  body('lastName').notEmpty().trim().withMessage('Familiya kiritilishi shart'),
  body('role').isIn(['admin', 'director', 'teacher', 'student', 'supervisor', 'accountant', 'hr', 'reception', 'callcenter']).withMessage('Noto\'g\'ri rol')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const errorMessages = errors.array().map(err => err.msg).join(', ');
      return res.status(400).json({
        message: errorMessages,
        errors: errors.array()
      });
    }

    let { phone, passportNumber, passportSeriesNumber, jshshir, password, firstName, lastName, role, studentId, teacherId, address, dateOfBirth, parentName, parentPhone, parentJshshir, email, specialty, experience, education, subjects, registrationDate, leftDate, classId, monthlyFee, salaryPerLesson } = req.body;

    // Ruxsat tekshiruvi: birinchi foydalanuvchi bo'lsa - har kim, aks holda ruxsat kerak
    const totalUsers = await User.countDocuments();
    if (totalUsers > 0) {
      if (!req.user) {
        return res.status(401).json({ message: 'Foydalanuvchi yaratish uchun avval tizimga kiring' });
      }
      const permKey = role === 'student' ? 'teacher.create_student'
        : (['admin', 'director', 'supervisor', 'accountant', 'hr', 'reception', 'callcenter'].includes(role) ? 'class.edit'  // HR roli yo'q hozircha — admin/director ham qila oladi
            : 'teacher.create_student');
      const allowed = req.user.role === 'admin' || req.user.role === 'director'
        || await hasPermission(req.user, permKey);
      if (!allowed) {
        return res.status(403).json({ message: `${role} yaratish uchun ruxsat yo'q` });
      }

      // O'qituvchi faqat o'zining sinfiga o'quvchi qo'sha oladi
      if (req.user.role === 'teacher' && role === 'student') {
        if (!classId) {
          return res.status(400).json({ message: 'Sinf tanlanishi shart' });
        }
        const owns = await Class.exists({
          _id: classId,
          $or: [{ classTeacher: req.user._id }, { 'subjects.teacher': req.user._id }],
          isActive: true
        });
        if (!owns) {
          return res.status(403).json({ message: "Faqat o'zingizning sinfingizga o'quvchi qo'sha olasiz" });
        }
      }
    }

    // Clean phone numbers (remove formatting)
    phone = phone.replace(/\D/g, '');
    if (!phone.startsWith('998')) {
      phone = '998' + phone;
    }
    phone = '+' + phone;

    if (parentPhone) {
      parentPhone = parentPhone.replace(/\D/g, '');
      if (!parentPhone.startsWith('998')) {
        parentPhone = '998' + parentPhone;
      }
      parentPhone = '+' + parentPhone;
    }

    // Telefon raqam butun tizimda yagona bo'lishi kerak (o'quvchi va o'qituvchi uchun ham).
    const existingUser = await User.findOne({ phone }).select('_id');
    if (existingUser) {
      return res.status(400).json({ message: PHONE_EXISTS_MESSAGE });
    }

    // Create new user
    const userData = {
      phone,
      password,
      firstName,
      lastName,
      role
    };

    if (passportNumber) userData.passportNumber = passportNumber;
    if (passportSeriesNumber) userData.passportSeriesNumber = passportSeriesNumber.toUpperCase();
    if (jshshir) userData.jshshir = jshshir;
    if (address) userData.address = address;
    if (dateOfBirth) userData.dateOfBirth = dateOfBirth;
    // Also accept birthDate field (used by accountant/hr forms)
    if (req.body.birthDate && !dateOfBirth) userData.dateOfBirth = req.body.birthDate;
    if (parentName) userData.parentName = parentName;
    if (parentPhone) userData.parentPhone = parentPhone;
    if (parentJshshir) userData.parentJshshir = parentJshshir;
    if (typeof email === 'string' && email.trim()) {
      userData.email = email.trim().toLowerCase();
    }
    if (specialty) userData.specialty = specialty;
    if (experience) userData.experience = experience;
    if (education) userData.education = education;
    if (registrationDate) userData.registrationDate = registrationDate;
    if (leftDate) userData.leftDate = leftDate;

    // Student specific: classId and monthlyFee
    if (role === 'student') {
      if (classId) userData.classId = classId;
      if (monthlyFee) {
        const fee = parseFloat(monthlyFee);
        if (!isNaN(fee) && fee >= 0) {
          userData.monthlyFee = fee;
        }
      }
    }

    // Handle subjects array for teachers
    if (role === 'teacher') {
      if (salaryPerLesson !== undefined) {
        const salaryRate = parseNonNegativeAmount(salaryPerLesson, 'Maosh miqdori');
        if (salaryRate === null) {
          return res.status(400).json({ message: 'Maosh miqdori kiritilishi kerak' });
        }
        userData.salaryPerLesson = salaryRate;
      }

      if (req.body['subjects[]']) {
        userData.subjects = Array.isArray(req.body['subjects[]'])
          ? req.body['subjects[]']
          : [req.body['subjects[]']];
      } else if (subjects) {
        userData.subjects = Array.isArray(subjects) ? subjects : [subjects];
      }
    }

    // Add profile image if uploaded (ham diskka, ham MongoDB'ga — Render restart'da o'chmasligi uchun)
    if (req.file) {
      // Get the subdirectory based on role
      const roleSubdir = role === 'student' ? 'students' : role === 'teacher' ? 'teachers' : 'admins';
      userData.profileImage = `/uploads/profiles/${roleSubdir}/${req.file.filename}`;
      const dataUrl = await buildProfileImageDataUrl(req.file);
      if (dataUrl) userData.profileImageData = dataUrl;
    }

    if (role === 'student' && studentId) {
      userData.studentId = studentId;
    }
    if (role === 'teacher' && teacherId) {
      userData.teacherId = teacherId;
    }

    const user = new User(userData);
    await user.save();

    // If student has classId, add student to Class.students array
    if (role === 'student' && classId) {
      await Class.findByIdAndUpdate(
        classId,
        { $addToSet: { students: user._id } }
      );
    }

    // Avtomatik chat guruhlariga qo'shish
    try {
      if (role === 'student' && classId) {
        await ensureClassRoom(classId);
      } else if (role === 'teacher') {
        await ensureGlobalGroup('teachers_group');
      } else if (STAFF_ROLES.includes(role)) {
        await ensureGlobalGroup('staff_group');
      }
    } catch (chatErr) {
      console.warn('Chat group sync failed:', chatErr.message);
    }

    const token = generateToken(user._id);

    res.status(201).json({
      token,
      user: {
        _id: user._id,
        phone: user.phone,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        plan: user.plan === 'pro' ? 'pro' : 'free'
      }
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];
      if (field === 'phone') {
        return res.status(400).json({ message: PHONE_EXISTS_MESSAGE });
      }
      if (field === 'studentId') {
        return res.status(400).json({ message: 'Bu o\'quvchi ID allaqachon mavjud' });
      }
      if (field === 'teacherId') {
        return res.status(400).json({ message: 'Bu o\'qituvchi ID allaqachon mavjud' });
      }
      return res.status(400).json({ message: 'Bu ma\'lumot allaqachon mavjud' });
    }
    if (error.name === 'ValidationError') {
      const messages = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ message: messages[0] || 'Ma\'lumotlar formati noto\'g\'ri' });
    }
    // Error is logged by error handling middleware
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post('/login', verifyRecaptcha({ action: 'login' }), [
  body('phone').custom((value) => {
    // Remove all non-digits
    const cleaned = value.replace(/\D/g, '');
    // Check if it's a valid Uzbek number (9 digits or 998 + 9 digits)
    if (cleaned.length === 9 || (cleaned.length === 12 && cleaned.startsWith('998'))) {
      return true;
    }
    throw new Error('Valid Uzbek phone number is required (9 or 12 digits)');
  }),
  body('password').exists()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    let { phone, password } = req.body;

    // Clean phone number (remove formatting)
    phone = phone.replace(/\D/g, '');
    if (!phone.startsWith('998')) {
      phone = '998' + phone;
    }
    phone = '+' + phone;

    // Check if user exists (populate classId for students)
    // 1) avval tozalangan formatda qidiramiz (+998901234567)
    let user = await User.findOne({ phone })
      .populate('classId', 'name grade section');
    // 2) fallback: eski yozuvlar (+998-97-562-30-01, probelli formatlar) uchun —
    // raqamlar orasidagi chiziqcha/probel'larga e'tibor bermasdan qidiramiz
    // va topilsa — telefonni avtomatik to'g'rilab qo'yamiz (o'z-o'zini davolash)
    if (!user) {
      const last9 = phone.replace(/\D/g, '').slice(-9);
      if (/^\d{9}$/.test(last9)) {
        const flexiblePattern = last9.split('').join('[-\\s]*') + '$';
        user = await User.findOne({ phone: { $regex: flexiblePattern } })
          .populate('classId', 'name grade section');
        if (user && user.phone !== phone) {
          console.warn(`Login auto-heal phone userId=${user._id} old=${user.phone} new=${phone}`);
          try {
            user.phone = phone;
            await user.save();
          } catch (e) { /* dublikatsiya bo'lsa — login baribir davom etadi */ }
        }
      }
    }
    if (!user) {
      console.warn(`Login failed [PHONE_NOT_FOUND] phone=${phone}`);
      return res.status(401).json({ message: 'Telefon raqami yoki parol noto\'g\'ri' });
    }
    if (!user.isActive) {
      console.warn(`Login failed [INACTIVE] phone=${phone} userId=${user._id} role=${user.role}`);
      return res.status(401).json({ message: 'Telefon raqami yoki parol noto\'g\'ri' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      console.warn(`Login failed [WRONG_PASSWORD] phone=${phone} userId=${user._id} role=${user.role}`);
      return res.status(401).json({ message: 'Telefon raqami yoki parol noto\'g\'ri' });
    }

    const token = generateToken(user._id);
    const activePro = user.plan === 'pro'
      && (!user.planExpiresAt || new Date(user.planExpiresAt).getTime() > Date.now());

    res.json({
      token,
      user: {
        _id: user._id,
        phone: user.phone,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        profileImage: user.profileImage,
        classId: user.classId,
        plan: activePro ? 'pro' : 'free',
        planExpiresAt: activePro ? (user.planExpiresAt || null) : null
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

// @route   GET /api/auth/me
// @desc    Get current user
// @access  Private
router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select('-password')
      .populate('classId', 'name grade section')
      .populate('subjects', 'name code')
      .populate('classes', 'name grade section');

    if (!user) {
      return res.status(404).json({ message: 'Foydalanuvchi topilmadi' });
    }

    const userData = user.toObject();
    const activePro = userData.plan === 'pro'
      && (!userData.planExpiresAt || new Date(userData.planExpiresAt).getTime() > Date.now());
    userData.plan = activePro ? 'pro' : 'free';
    userData.planExpiresAt = activePro ? (userData.planExpiresAt || null) : null;
    res.json(userData);
  } catch (error) {
    // Error is logged by error handling middleware
    res.status(500).json({ message: 'Server error' });
  }
});

// @route   PUT /api/auth/plan
// @desc    Joriy foydalanuvchining tarifini Free ga tushirish (Pro faqat ariza va direktor tasdig'i bilan)
// @access  Private
router.put('/plan', auth, async (req, res) => {
  try {
    const plan = String(req.body?.plan || '').trim().toLowerCase();
    if (plan === 'pro') {
      return res.status(400).json({
        message: "Pro tarifga o'tish uchun ariza qoldiring. To'lov naqd pul orqali amalga oshiriladi va direktor tasdiqlaydi"
      });
    }
    if (plan !== 'free') {
      return res.status(400).json({ message: "Tarif noto'g'ri. Faqat free bo'lishi mumkin" });
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { plan, planUpdatedAt: new Date(), planExpiresAt: null } },
      { new: true, runValidators: true }
    ).select('plan planUpdatedAt planExpiresAt');

    if (!updated) {
      return res.status(404).json({ message: 'Foydalanuvchi topilmadi' });
    }

    res.json({
      message: 'Tarif saqlandi',
      plan: updated.plan,
      planUpdatedAt: updated.planUpdatedAt,
      planExpiresAt: updated.planExpiresAt
    });
  } catch (error) {
    console.error('Plan update error:', error);
    res.status(500).json({ message: "Tarifni saqlashda xatolik yuz berdi" });
  }
});

module.exports = router;
