// Pro tarifni tekshiruvchi middleware.
// Pro faolligi: plan === 'pro' va muddati tugamagan bo'lishi shart.
const isActiveProUser = (user) => {
  if (!user || user.plan !== 'pro') return false;
  if (!user.planExpiresAt) return true;
  const expiry = new Date(user.planExpiresAt).getTime();
  return Number.isFinite(expiry) && expiry > Date.now();
};

const requirePro = (req, res, next) => {
  if (isActiveProUser(req.user)) return next();
  return res.status(403).json({
    message: "Bu imkoniyat faqat Pro tarif uchun. Tariflar bo'limida Pro ga ariza qoldiring.",
    code: 'PRO_REQUIRED'
  });
};

module.exports = { requirePro, isActiveProUser };
