const express = require('express');
const mongoose = require('mongoose');
const TariffRequest = require('../../models/users/TariffRequest');
const User = require('../../models/users/User');
const { auth, authorize } = require('../../middleware/auth');

const router = express.Router();

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// Pro tarif paketlari (oy) va naqd to'lov summasi (so'm)
const PRO_PACKAGE_PRICES = {
  1: 25000,
  3: 65000,
  6: 120000
};

const normalizePhone = (value) => {
  let digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 9) digits = `998${digits}`;
  return digits;
};

// Oy qo'shish: 31-yanvar + 1 oy = 28/29-fevral (oshib ketmasligi uchun).
const addMonths = (date, months) => {
  const result = new Date(date.getTime());
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, lastDay));
  return result;
};

// GET /api/tariff-requests/me — joriy foydalanuvchining arizalari
router.get('/me', auth, async (req, res) => {
  try {
    const requests = await TariffRequest.find({ user: req.user._id })
      .populate('reviewedBy', 'firstName lastName role')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const pendingRequest = requests.find((r) => r.status === 'pending') || null;
    res.json({ requests, pendingRequest });
  } catch (error) {
    console.error('Get my tariff requests error:', error);
    res.status(500).json({ message: "Arizalarni yuklashda xatolik yuz berdi" });
  }
});

// POST /api/tariff-requests — Pro tarif uchun ariza qoldirish (naqd to'lov)
router.post('/', auth, async (req, res) => {
  try {
    if (req.user.plan === 'pro') {
      return res.status(400).json({ message: "Sizda allaqachon Pro tarif mavjud" });
    }

    const existingPending = await TariffRequest.findOne({
      user: req.user._id,
      status: 'pending'
    });
    if (existingPending) {
      return res.status(409).json({
        message: "Sizda allaqachon ko'rib chiqilayotgan ariza bor",
        request: existingPending
      });
    }

    const phoneDigits = normalizePhone(req.body?.phone || req.user.phone);
    if (!(phoneDigits.length === 12 && phoneDigits.startsWith('998'))) {
      return res.status(400).json({ message: "To'g'ri telefon raqam kiriting" });
    }

    const packageMonths = Number(req.body?.packageMonths || 1);
    if (!PRO_PACKAGE_PRICES[packageMonths]) {
      return res.status(400).json({ message: "Paket noto'g'ri. 1, 3 yoki 6 oyni tanlang" });
    }
    const amount = PRO_PACKAGE_PRICES[packageMonths];

    const note = String(req.body?.note || '').trim().slice(0, 500);

    const request = await TariffRequest.create({
      user: req.user._id,
      requestedPlan: 'pro',
      paymentMethod: 'cash',
      packageMonths,
      amount,
      phone: `+${phoneDigits}`,
      note
    });

    res.status(201).json({
      message: "Ariza muvaffaqiyatli yuborildi",
      request
    });
  } catch (error) {
    console.error('Create tariff request error:', error);
    res.status(500).json({ message: "Ariza yuborishda xatolik yuz berdi" });
  }
});

// DELETE /api/tariff-requests/:id — o'zining kutilayotgan arizasini bekor qilish
router.delete('/:id', auth, async (req, res) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ message: "Noto'g'ri ariza ID" });
    }

    const request = await TariffRequest.findOne({
      _id: req.params.id,
      user: req.user._id
    });

    if (!request) {
      return res.status(404).json({ message: 'Ariza topilmadi' });
    }
    if (request.status !== 'pending') {
      return res.status(400).json({ message: "Faqat kutilayotgan arizani bekor qilish mumkin" });
    }

    await request.deleteOne();
    res.json({ message: 'Ariza bekor qilindi' });
  } catch (error) {
    console.error('Cancel tariff request error:', error);
    res.status(500).json({ message: "Arizani bekor qilishda xatolik yuz berdi" });
  }
});

// GET /api/tariff-requests — direktor/admin uchun barcha arizalar
router.get('/', auth, authorize('admin', 'director'), async (req, res) => {
  try {
    const status = String(req.query.status || '').trim();
    const filter = ['pending', 'approved', 'rejected'].includes(status) ? { status } : {};

    const [requests, pending, approved, rejected] = await Promise.all([
      TariffRequest.find(filter)
        .populate('user', 'firstName lastName phone role plan profileImage')
        .populate('reviewedBy', 'firstName lastName role')
        .sort({ createdAt: -1 })
        .limit(300)
        .lean(),
      TariffRequest.countDocuments({ status: 'pending' }),
      TariffRequest.countDocuments({ status: 'approved' }),
      TariffRequest.countDocuments({ status: 'rejected' })
    ]);

    res.json({
      requests,
      counts: {
        pending,
        approved,
        rejected,
        total: pending + approved + rejected
      }
    });
  } catch (error) {
    console.error('List tariff requests error:', error);
    res.status(500).json({ message: "Arizalarni yuklashda xatolik yuz berdi" });
  }
});

// PATCH /api/tariff-requests/:id — arizani tasdiqlash yoki rad etish
router.patch('/:id', auth, authorize('admin', 'director'), async (req, res) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ message: "Noto'g'ri ariza ID" });
    }

    const action = String(req.body?.action || '').trim().toLowerCase();
    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ message: "Amal noto'g'ri. approve yoki reject bo'lishi kerak" });
    }

    const reviewNote = String(req.body?.reviewNote || '').trim().slice(0, 500);
    const nextStatus = action === 'approve' ? 'approved' : 'rejected';

    const updated = await TariffRequest.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      {
        $set: {
          status: nextStatus,
          reviewedBy: req.user._id,
          reviewedAt: new Date(),
          reviewNote
        }
      },
      { new: true }
    );

    if (!updated) {
      const existing = await TariffRequest.findById(req.params.id).select('status').lean();
      if (!existing) {
        return res.status(404).json({ message: 'Ariza topilmadi' });
      }
      return res.status(400).json({ message: "Bu ariza allaqachon ko'rib chiqilgan" });
    }

    let planExpiresAt = null;
    if (action === 'approve') {
      const months = PRO_PACKAGE_PRICES[updated.packageMonths] ? updated.packageMonths : 1;
      // Faol Pro muddati bo'lsa, yangi paket uni uzaytiradi (qolgan kunlar yo'qolmaydi).
      const target = await User.findById(updated.user).select('plan planExpiresAt').lean();
      const now = new Date();
      let baseDate = now;
      if (target?.plan === 'pro' && target.planExpiresAt) {
        const currentExpiry = new Date(target.planExpiresAt);
        if (currentExpiry.getTime() > now.getTime()) baseDate = currentExpiry;
      }
      planExpiresAt = addMonths(baseDate, months);
      await User.findByIdAndUpdate(
        updated.user,
        { $set: { plan: 'pro', planUpdatedAt: new Date(), planExpiresAt } },
        { runValidators: true }
      );
    }

    const populated = await TariffRequest.findById(updated._id)
      .populate('user', 'firstName lastName phone role plan profileImage planExpiresAt')
      .populate('reviewedBy', 'firstName lastName role')
      .lean();

    res.json({
      message: action === 'approve' ? 'Ariza tasdiqlandi va Pro tarif faollashtirildi' : 'Ariza rad etildi',
      request: populated,
      plan: action === 'approve' ? 'pro' : undefined,
      planExpiresAt: action === 'approve' ? planExpiresAt : undefined
    });
  } catch (error) {
    console.error('Review tariff request error:', error);
    res.status(500).json({ message: "Arizani ko'rib chiqishda xatolik yuz berdi" });
  }
});

module.exports = router;
